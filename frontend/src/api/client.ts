/**
 * API 클라이언트. 모든 백엔드 호출이 여기를 지난다 — 토큰 부착·만료 시 재발급·재시도를
 * 화면마다 흩어 두지 않으려고 한 곳에 모았다.
 *
 * 개발 중에는 Vite 프록시가 `/api`를 `localhost:8080`으로 넘긴다. 같은 오리진이라
 * 리프레시 쿠키(`HttpOnly`, `SameSite=Strict`)가 CORS 없이 그대로 실린다.
 */

import { HOLD_LIMIT_MS, inTurn } from './cookieTurn.ts'
import { ApiError, ErrorCodes, LoginEnded, toApiError } from './errors.ts'
import { accessTokenOf, currentLogin, endIfChanged, endLogin, isCurrent, renewToken, userIdOf } from './login.ts'
import type { Login } from './login.ts'
import { standingOf } from './loginRecord.ts'
import { trackSave } from './saves.ts'
import type { Sending } from './saves.ts'
import type { RefreshResponse } from './types'

const BASE_URL = '/api/v1'

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  /** JSON으로 직렬화해 보낼 본문. 없으면 Content-Type도 붙이지 않는다. */
  body?: unknown
  /**
   * 인증 헤더를 붙이지 않고, 401을 받아도 재발급을 시도하지 않는다.
   * 가입·로그인·재발급처럼 액세스 토큰 없이 부르는 경로에 쓴다. 누구의 것도 아니라서 로그인이 끝나도 이어진다.
   */
  anonymous?: boolean
  /** 그만두는 신호. 답의 본문을 받는 중에도, 재발급을 기다리는 중에도 그만둔다. 함께 쓰는 재발급 요청은 끊지 않는다 */
  signal?: AbortSignal
  /** 화면을 닫아도 브라우저가 끝까지 보낸다. 본문은 64KB까지다 */
  keepalive?: boolean
  /** 리프레시 쿠키를 바꾸는 요청(로그인 · 로그아웃 · 재발급). 모든 탭이 차례로 보낸다({@link inTurn}) */
  changesCookie?: boolean
  /** 보낸 때부터 답을 기다리는 시간. 차례나 재발급을 기다리는 시간은 넣지 않는다 */
  answerWithinMs?: number
  /** 사용자가 고친 것을 저장하는 요청인가. 로그아웃이 끝나기를 기다린다. 적지 않으면 GET이 아닌 것이 그렇다 */
  isSave?: boolean
}

/** 재발급 실패로 보고 세션을 접을 오류 코드. */
const SESSION_DEAD = new Set<string>([ErrorCodes.TOKEN_INVALID, ErrorCodes.AUTHENTICATION_REQUIRED])

/** 진행 중인 재발급. **한 번에 하나만** 보낸다 — 만료되는 순간 여러 요청이 함께 401을 받는다 */
let refreshing: { work: Promise<string>; stop: AbortController } | null = null

/** 쿠키로 액세스 토큰을 새로 받는다. 누구의 것이 올지는 받아 봐야 안다 */
export function refreshAccessToken(): Promise<string> {
  if (refreshing) return refreshing.work
  const stop = new AbortController()
  const work = request<RefreshResponse>('/auth/refresh', {
    method: 'POST',
    anonymous: true,
    changesCookie: true,
    signal: stop.signal,
    answerWithinMs: HOLD_LIMIT_MS,
  })
    .then(({ accessToken }) => accessToken)
    .finally(() => {
      if (refreshing?.stop === stop) refreshing = null
    })
  refreshing = { work, stop }
  return work
}

/** 진행 중인 재발급을 그만둔다. 로그인하거나 로그인이 끝났을 때 부른다 — 늦게 온 답의 쿠키가 새 로그인을 덮지 않게 */
export function stopRefresh(): void {
  refreshing?.stop.abort(new LoginEnded())
  refreshing = null
}

let renewing: { login: Login; work: Promise<void> } | null = null

/**
 * 그 로그인의 토큰을 새로 받는다. 쿠키는 탭이 함께 써서 다른 사람의 것이 올 수 있다 — 그 토큰은 쓰지 않고 이 로그인을 끝낸다. 끝났으면
 * {@link LoginEnded}로 실패한다.
 *
 * <p>까닭은 이 브라우저에 적힌 것부터 본다. 다른 탭에서 로그아웃해 쿠키가 없어진 것을 만료됐다고 알리지 않는다.
 */
function renew(login: Login): Promise<void> {
  if (renewing?.login === login) return renewing.work
  login.ended.addEventListener('abort', stopRefresh, { once: true })
  const work = refreshAccessToken()
    .then((token) => {
      endIfChanged(login)
      if (!isCurrent(login)) return
      const userId = userIdOf(token)
      if (standingOf(userId) !== 'in') endLogin('expired')
      else if (userId !== login.userId) endLogin('switched')
      else renewToken(login, token)
    })
    .catch((e: unknown) => {
      endIfChanged(login)
      // 쿠키가 없거나 죽었다
      if (isCurrent(login) && e instanceof ApiError && SESSION_DEAD.has(e.code)) endLogin('expired')
      if (isCurrent(login)) throw e
    })
    .then(() => {
      if (!isCurrent(login)) throw new LoginEnded()
    })
    .finally(() => {
      login.ended.removeEventListener('abort', stopRefresh)
      if (renewing?.work === work) renewing = null
    })
  renewing = { login, work }
  return work
}

/** 401을 받았을 때 재발급을 시도해볼 만한 코드인지. */
function isRetryableAuthError(error: ApiError): boolean {
  // TOKEN_EXPIRED  — 만료. 재발급이 정확히 이 경우를 위한 것이다.
  // AUTHENTICATION_REQUIRED — 헤더를 못 붙였다. 새로고침 직후 메모리가 빈 상태가 이에 해당한다.
  //
  // TOKEN_INVALID는 뺀다. 서명이 안 맞는 토큰을 들고 있었다는 뜻이라 재발급으로
  // 수습할 상황이 아니고, 반복하면 서버의 재사용 감지를 자극한다.
  return (
    error.status === 401 &&
    (error.code === ErrorCodes.TOKEN_EXPIRED || error.code === ErrorCodes.AUTHENTICATION_REQUIRED)
  )
}

/**
 * 서버에 묻는다. 요청은 **부를 때의 로그인**의 것이다(결정 기록 D-52).
 *
 * <p>보내기 직전마다 — 재발급을 기다렸다 다시 보낼 때도 — 그 로그인이 이어지는지, 다른 탭에서 바뀌지 않았는지(D-59) 보고, 끝났으면 보내지
 * 않는다. 보낸 뒤에 끝났으면 답을 돌려주지 않는다. 읽는 것은 요청도 끊고, 저장은 끊지 않는다 — 끊어도 서버에서는 저장됐을 수 있고, 끊지
 * 않으면 마저 저장된다. 어느 쪽이든 기다리던 쪽은 바로 {@link LoginEnded}를 받는다.
 */
export function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', anonymous = false, signal } = options
  const login = anonymous ? null : currentLogin()
  // 로그인 없이 부른 것은 누구의 것인지 모른다. 쿠키로 되살려 보내면 그때 로그인해 있는 사람의 것이 된다
  if (!anonymous && login === null) return Promise.reject(new LoginEnded())

  const sending: Sending = { isWithServer: false }
  const stop = new AbortController()
  return new Promise<T>((resolve, reject) => {
    const onStop = () => {
      reject(toNetworkError(signal?.reason))
      stop.abort(signal?.reason)
    }
    const onLoginEnded = () => {
      reject(new LoginEnded(sending.isWithServer))
      if (method === 'GET') stop.abort(login?.ended.reason)
    }
    signal?.addEventListener('abort', onStop, { once: true })
    login?.ended.addEventListener('abort', onLoginEnded, { once: true })
    if (signal?.aborted) onStop()

    // 보내기 전에 센다 — 보내려는 순간 다른 탭에서 로그인이 바뀐 것을 알면, 이것도 저장하지 못한 것으로 알려야 한다
    let start!: (answer: Promise<T>) => void
    const work = new Promise<T>((settle) => (start = settle))
    if (login && (options.isSave ?? method !== 'GET')) trackSave(login, sending, work)
    start(exchange<T>(path, options, login, stop, sending))
    work.then(resolve, reject).finally(() => {
      signal?.removeEventListener('abort', onStop)
      login?.ended.removeEventListener('abort', onLoginEnded)
    })
  })
}

async function exchange<T>(
  path: string,
  { method = 'GET', body, keepalive, changesCookie = false, answerWithinMs }: RequestOptions,
  login: Login | null,
  stop: AbortController,
  sending: Sending,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined

  const send = async (): Promise<Response> => {
    // 차례나 재발급을 기다리는 사이 끝났을 수 있다. 다른 탭에서 바뀐 것도 여기서 막는다 — 알림(`loginWatch.ts`)은 놓칠 수 있다.
    // 나가는 요청은 막지 않는다. 나갔다고 적어 두고 서버에 마저 알리는 때가 있다(D-54)
    if (login && !changesCookie) endIfChanged(login)
    const token = login && accessTokenOf(login)
    if (login && !token) throw new LoginEnded()
    const headers: Record<string, string> = {}
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (token) headers.Authorization = `Bearer ${token}`

    sending.isWithServer = true
    if (answerWithinMs !== undefined) {
      timer = setTimeout(() => stop.abort(new DOMException('시간 초과', 'TimeoutError')), answerWithinMs)
    }
    try {
      return await fetch(`${BASE_URL}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        // 리프레시 쿠키를 싣기 위해. 프록시 덕에 같은 오리진이라 기본값과 같지만
        // 의도를 드러내려고 명시한다.
        credentials: 'same-origin',
        signal: stop.signal,
        keepalive,
      })
    } catch (e) {
      throw toNetworkError(e)
    }
  }
  const ask = () => (changesCookie ? inTurn(send) : send())

  try {
    let response = await ask()

    if (!response.ok) {
      const error = await toApiError(response)
      if (response.status === 401) sending.isWithServer = false

      if (login === null || !isRetryableAuthError(error)) throw error
      // 만료의 답이 늦게 왔다. 끝난 로그인을 위해 지금 쿠키를 바꾸지 않는다
      if (!isCurrent(login)) throw new LoginEnded()

      // 재발급은 한 번만 시도한다. 그래도 실패하면 세션이 끝난 것이다.
      await renew(login)
      response = await ask()

      if (!response.ok) throw await toApiError(response)
    }

    return await parseBody<T>(response)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 204와 빈 본문을 정상으로 처리한다. 로그아웃·탈퇴가 204로 온다.
 *
 * 머리만 받고 본문이 끊기거나 서버의 답이 아닌 것(공용 와이파이의 안내 화면 등)이 오면 처리됐는지 알 수 없다. 답을 아예 못 받은 것과
 * 같은 실패로 올린다 — 그래야 화면이 알리고, 저장됐는지 다시 읽어 본다.
 */
async function parseBody<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T
  const text = await response.text().catch((e: unknown) => {
    throw toNetworkError(e)
  })
  if (!text) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new ApiError(0, ErrorCodes.NETWORK_ERROR, '서버의 답을 읽지 못했어요')
  }
}

/** 요청을 취소한 경우는 오류가 아니라 흐름이므로 그대로 올린다. 시간이 다 되어 그만둔 것(TimeoutError)은 연결하지 못한 것이다. */
function toNetworkError(e: unknown): unknown {
  if (e instanceof LoginEnded || (e instanceof DOMException && e.name === 'AbortError')) return e
  return new ApiError(0, ErrorCodes.NETWORK_ERROR, '서버에 연결하지 못했어요')
}
