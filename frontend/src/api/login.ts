import { LoginEnded, unreadableAnswer } from './errors.ts'
import { changeSince, loginNo } from './loginRecord.ts'
import type { LoginChange } from './loginRecord.ts'
import { trackSave } from './saves.ts'

/**
 * 지금 로그인과 그 액세스 토큰. **메모리에만 둔다** — 새로고침하면 리프레시 쿠키로 되살린다(`auth/session.ts`).
 *
 * <p>로그인은 사람이 아니라 **한 번의 로그인**이다(결정 기록 D-52). 로그인하거나 쿠키로 되살릴 때 생기고, 토큰을 새로 받아도 그대로이며,
 * 나가거나 · 만료되거나 · 쿠키가 다른 사람의 것이 되면 끝난다. 같은 사람이 나갔다 들어와도 새것이다 — 사용자 번호만 견주면 나가기 전에 하던
 * 일이 다시 들어온 뒤에 이어진다.
 *
 * <p>**한 번 연 앱에는 한 사람만 로그인한다.** 다른 사람이면 앱을 새로 연다(`reopenApp`). 메모리에 남은 앞 사람의 것 — 줄 세운 저장, 늦은
 * 답, 모듈의 값 — 을 하나씩 지우지 않아도 되고, 앞으로 만들 기능이 지우는 것을 잊어도 다음 사람의 이름으로 나가지 않는다.
 */
export interface Login {
  readonly userId: number
  /** 시작할 때 이 브라우저에 적혀 있던 번호({@link loginNo}). 다른 탭에서 나갔다 들어온 것을 가린다 */
  readonly no: string | null
  /** 끝나면 울린다. 기다리던 요청은 여기서 그만둔다 */
  readonly ended: AbortSignal
}

/** 끝난 까닭 — 스스로 나갔다 · 만료됐다 · 다른 탭에서 바뀌었다({@link LoginChange}) */
export type LoginEnd = 'left' | 'expired' | Exclude<LoginChange, 'none'>
type LoginEndListener = (end: LoginEnd, login: Login) => void

let current: { login: Login; token: string; stop: AbortController } | null = null
/** 이 앱(한 번 연 화면)에 로그인했던 사람. 나가도 남는다 */
let person: number | null = null
let onLoginEnd: LoginEndListener | null = null

/** AuthProvider가 등록한다. API 계층이 리액트를 모르게 두려고 콜백으로 뺐다 */
export function setLoginEndListener(listener: LoginEndListener | null): void {
  onLoginEnd = listener
}

export function currentLogin(): Login | null {
  return current?.login ?? null
}

export function isCurrent(login: Login): boolean {
  return current?.login === login
}

/** 그 로그인의 토큰. 끝난 로그인이면 없다 */
export function accessTokenOf(login: Login): string | null {
  return current?.login === login ? current.token : null
}

/** 이 사람이 여기서 로그인할 수 있는가. 아니면 앱을 새로 열어야 한다 */
export function canStartLogin(userId: number): boolean {
  return person === null || person === userId
}

/** 로그인했다. 앞의 로그인이 있으면 여기서 끝난다 */
export function startLogin(token: string): Login {
  const userId = userIdOf(token)
  if (!canStartLogin(userId)) throw new Error('다른 사람이 쓰던 앱이다. 새로 열고 로그인해야 한다')
  endLogin('left')
  const stop = new AbortController()
  current = { login: { userId, no: loginNo(), ended: stop.signal }, token, stop }
  person = userId
  return current.login
}

/** 같은 로그인의 토큰만 새것으로 바꾼다 */
export function renewToken(login: Login, token: string): void {
  if (current?.login === login) current.token = token
}

/** 로그인이 끝났다. 기다리던 요청이 모두 {@link LoginEnded}로 끝나고, 줄 서 있던 것은 보내지지 않는다 */
export function endLogin(end: LoginEnd): void {
  const ending = current
  if (ending === null) return
  current = null
  ending.stop.abort(new LoginEnded())
  onLoginEnd?.(end, ending.login)
}

/** 다른 탭에서 로그인이 바뀌었으면 이 로그인을 끝낸다. 요청을 보내기 직전과, 바뀌었을 수 있는 때마다 부른다(`loginWatch.ts`) */
export function endIfChanged(login: Login): void {
  const change = changeSince(login)
  if (change !== 'none' && isCurrent(login)) endLogin(change)
}

/**
 * 나중에 할 저장을 지금 로그인에 묶는다. 차례가 왔을 때 그 로그인이 끝났으면 하지 않는다 — 같은 사람이 다시 들어와 있어도 그렇다.
 *
 * <p>요청은 부를 때의 로그인에 묶인다(`client.ts`). 앞의 것을 기다렸다가 부르는 요청이면 만든 때와 부르는 때가 달라서 이것으로 감싼다.
 * 차례를 기다리는 동안에도 아직 하지 못한 저장으로 센다. 돌려준 함수는 반드시 부른다 — 부르지 않으면 로그아웃이 끝까지 기다린다.
 */
export function boundToLogin<T>(work: () => Promise<T>): () => Promise<T> {
  const login = currentLogin()
  if (login === null) return () => Promise.reject(new LoginEnded())
  let endTurn!: (failed?: Promise<never>) => void
  trackSave(login, { isWithServer: false }, new Promise<unknown>((settle) => (endTurn = settle)))
  return () => {
    if (isCurrent(login)) {
      const result = work()
      endTurn()
      return result
    }
    const failed = Promise.reject(new LoginEnded())
    endTurn(failed)
    return failed
  }
}

/** 토큰에 적힌 사용자. 믿을 수 있는지는 서버가 보고, 여기서는 누구의 것인지만 읽는다 */
export function userIdOf(token: string): number {
  let userId: unknown
  try {
    const body = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    userId = Number((JSON.parse(atob(body)) as { sub?: unknown }).sub)
  } catch {
    throw unreadableAnswer()
  }
  if (!Number.isInteger(userId)) throw unreadableAnswer()
  return userId as number
}
