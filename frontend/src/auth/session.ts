import { getMe, logout } from '../api/auth.ts'
import { refreshAccessToken } from '../api/client.ts'
import { atMost, HOLD_LIMIT_MS } from '../api/cookieTurn.ts'
import { ErrorCodes, isApiError, isLoginEnded, LoginEnded } from '../api/errors.ts'
import { canStartLogin, currentLogin, endLogin, isCurrent, renewToken, startLogin, userIdOf } from '../api/login.ts'
import type { ApiError } from '../api/errors.ts'
import type { Login } from '../api/login.ts'
import { noteLogout, noteRestored, setTabUser, signedIn, standingOf, tabUser } from '../api/loginRecord.ts'
import { finishSaves, unfinishedSaves } from '../api/saves.ts'
import type { Unsaved } from '../api/saves.ts'
import type { MeResponse, TokenResponse } from '../api/types.ts'
import type { SignedIn } from './auth-context.ts'

/** 로그인을 되살리고 끝내는 차례(결정 기록 D-52 · D-54). 화면을 모른다 — `npm test`가 Node로 바로 읽는다. */

/** 밀린 저장을 기다리는 시간. 사용자가 로그아웃을 누르고 기다릴 만한 만큼이다 */
export const SAVE_WAIT_MS = 3_000
/** 로그아웃 요청을 기다리는 시간. 저장을 기다린 뒤부터 따로 세고, 차례와 재발급을 기다리는 시간도 넣는다 */
export const LOGOUT_LIMIT_MS = 5_000

/** 앱을 켤 때 쿠키로 로그인을 되살린다. 되살릴 것이 없으면 null이거나 실패한다 */
export async function restoreLogin(): Promise<Login | null> {
  const token = await refreshAccessToken()
  const userId = userIdOf(token)
  const standing = standingOf(userId)
  // 다음 사람이 로그인한 뒤에 늦게 온 답이 되돌려 놓은 쿠키다. 앞 사람의 화면을 열지 않는다
  if (standing === 'replaced') return null
  // 번호를 먼저 적어야 이 로그인이 그 번호를 안다
  if (standing === 'in') noteRestored(userId)
  const login = startLogin(token)
  if (standing === 'out') {
    // 로그아웃을 눌렀는데 서버에 닿지 못했던 로그인이다. 되살리지 않고 마저 끝낸다
    await leaveServer(login)
    if (isCurrent(login)) endLogin('left')
    return null
  }
  return login
}

/** 화면이 열린 로그인. 로그인했어도 프로필을 읽어 열기 전이면 아니다 */
let opened: Login | null = null

/** 이 로그인으로 화면을 열었다 */
export function noteOpened(login: Login): void {
  opened = login
}

/** 마지막으로 누른 로그인. {@code login}은 아직 열지 못한 것이고, 다시 누르면 다음 것이 물려받아 정리한다 */
let attempt: { login: Login | null } | null = null

/** 로그인을 눌러 답을 기다리는 중인가. 그 사이 다른 탭의 로그인으로 열지 않는다 */
function isSigningIn(): boolean {
  return attempt !== null
}

const markNow = () => signedIn()?.mark ?? null
/** 쿠키로 들어가 보았지만 되지 않은 로그인. 누가 새로 로그인하기 전에는 {@link followOther}가 다시 열지 않는다 */
let tried: string | null = null

/** 지금 적혀 있는 로그인은 만료됐다 */
export function noteDead(): void {
  tried = markNow()
}

/**
 * 쿠키로 열어 본 결과 — 열었다 · 로그인이 없다 · 로그인해 있던 것이 끝나 있다 · **모른다**(로그인해 있던 사람이 있는데 서버의 답을 받지 못했다,
 * 결정 기록 D-60).
 */
export type Opened = 'opened' | 'none' | 'expired' | 'unsure'

/** 되살렸는데 프로필을 받지 못한 로그인. 다시 열 때 이것부터 쓴다 — 프로필만 실패하는 동안 재발급을 되풀이하지 않게 */
let restored: Login | null = null

let opening: Promise<Opened> | null = null

/**
 * 쿠키로 로그인을 되살려 화면을 연다 — 앱을 켤 때와, 다른 탭에서 로그인한 것을 알았을 때. 한 번에 하나만 연다.
 *
 * <p>여는 사이 다른 탭에서 로그인이 또 바뀌면 그것으로 다시 연다. 먼저 것에서 멈추면 아무것도 보이지 않는 화면이 남는다.
 *
 * @return 이 탭을 쓰던 사람과 다른 사람이면 열지 않고 로그인을 끝낸다({@code switched})
 */
export function openByCookie(enter: (me: MeResponse) => void): Promise<Opened> {
  const open = async () => {
    for (;;) {
      const opened = await openOnce(enter)
      if (opened === 'opened') return opened
      const follow = followOther()
      // 모르는 사이 다른 사람이 로그인했으면 그것은 안다
      if (follow === 'tell') return 'none'
      if (follow === 'stay') return opened
    }
  }
  opening ??= open().finally(() => (opening = null))
  return opening
}

async function openOnce(enter: (me: MeResponse) => void): Promise<Opened> {
  let mark = markNow()
  let login = restored !== null && isCurrent(restored) ? restored : null
  let opened: Opened = 'none'
  restored = null
  try {
    login ??= await restoreLogin()
    // 처음이면 되살리며 적었다
    mark = markNow()
    const before = tabUser()
    if (login !== null && before !== null && before !== login.userId) endLogin('switched')
    else if (login !== null) {
      setTabUser(login.userId)
      const me = await getMe({ answerWithinMs: HOLD_LIMIT_MS })
      noteOpened(login)
      enter(me)
      return 'opened'
    }
  } catch (err) {
    if (signedIn() !== null && isApiError(err) && !isLoginEnded(err)) opened = isRefusal(err) ? 'expired' : 'unsure'
    // 여는 사이 로그인했으면 그것은 그대로 둔다
    if (login !== null && isCurrent(login)) {
      if (opened === 'unsure') restored = login
      else endLogin('left')
    }
  }
  tried = mark
  return opened
}

/** 로그인이 없다는 서버의 답인가 — 401이거나 없어진 계정이다. 나머지는 닿지 못했거나, 서버가 잘못됐거나, 서버가 아닌 것이 답한 것이다 */
function isRefusal(err: ApiError): boolean {
  return err.status === 401 || err.code === ErrorCodes.RESOURCE_NOT_FOUND
}

/** 로그인 화면에 있는 탭이 할 일 — 그대로 둔다 · 다른 탭의 로그인으로 연다 · 다른 사람이라 알리고 누르게 한다(D-53) */
export type Follow = 'stay' | 'open' | 'tell'

export function followOther(): Follow {
  const other = signedIn()
  if (other === null || isSigningIn()) return 'stay'
  const before = tabUser()
  const isSomeoneElse = (before !== null && before !== other.userId) || !canStartLogin(other.userId)
  if (isSomeoneElse) return 'tell'
  return other.mark === tried ? 'stay' : 'open'
}

/**
 * 로그인한다. 프로필까지 읽어야 로그인한 것이고, 못 읽으면 이 시도가 만든 로그인만 되돌린다 — 로그인하지 못했다고 보이는데 이 브라우저는
 * 로그인돼 있게 두지 않는다.
 *
 * <p>답을 기다리다 다시 누를 수 있다. **마지막에 누른 것만 이어지고**, 앞의 것은 늦게 되거나 실패해도 아무것도 바꾸지 않고 알리지도 않는다
 * ({@link LoginEnded}).
 *
 * <p>이 앱을 다른 사람이 쓰고 있었으면 시작하지 않는다. 부른 쪽이 앱을 새로 열면 쿠키로 되살아난다.
 */
export async function signIn(send: () => Promise<TokenResponse>, enter: (me: MeResponse) => void): Promise<SignedIn> {
  const mine = { login: attempt?.login ?? null }
  attempt = mine
  const stopIfReplaced = () => {
    if (attempt !== mine) throw new LoginEnded()
  }
  try {
    const { accessToken } = await send()
    const userId = userIdOf(accessToken)
    setTabUser(userId)
    if (!canStartLogin(userId)) return { userId, mustReopen: true }
    const now = currentLogin()
    if (now !== null && now === opened) {
      // 이미 들어와 있는 사람이 한 번 더 했다(늦게 닫은 구글 창). 하던 일이 끊기지 않게 그 로그인을 잇는다
      renewToken(now, accessToken)
    } else {
      mine.login = startLogin(accessToken)
      const me = await getMe()
      stopIfReplaced()
      noteOpened(mine.login)
      enter(me)
    }
    attempt = null
    return { userId, mustReopen: false }
  } catch (err) {
    stopIfReplaced()
    if (mine.login !== null) await signOut(() => Promise.resolve(), mine.login)
    stopIfReplaced()
    attempt = null
    throw err
  }
}

/**
 * 나간다. 밀린 저장을 기다리고, 서버에 알리고, 로그인을 끝낸다. 어느 것이 막혀도 정한 시간 안에 끝난다 — 눌렀는데 로그인된 채로 남는 것이
 * 더 나쁘다.
 *
 * @param before 로그인이 살아 있을 때 해야 하는 일. 저장을 기다리는 동안 함께 한다
 * @param login 끝낼 로그인. 이미 끝났으면 아무것도 하지 않는다 — 그 뒤에 한 로그인은 건드리지 않는다
 * @return 저장하지 못한 것이 남았는지
 */
export async function signOut(before: () => Promise<unknown>, login: Login | null = currentLogin()): Promise<Unsaved> {
  if (login === null || !isCurrent(login)) return 'none'
  await Promise.all([finishSaves(login, SAVE_WAIT_MS), atMost(SAVE_WAIT_MS, before())])
  await leaveServer(login)
  const unsaved = unfinishedSaves(login)
  if (isCurrent(login)) endLogin('left')
  return unsaved
}

/**
 * 서버에 로그아웃을 알린다. 닿지 못하면 쿠키가 남는데 화면은 그것을 지울 수 없다 — 나갔다고 적어 두고 그 사람이 다음에 열 때 마저 한다.
 *
 * <p>그 사이 다른 탭에서 다른 사람이 로그인했으면 알리지 않는다. 쿠키는 그 사람의 것이라 서버도 건드리지 않는다(D-55). 알리는 사이
 * 다시 로그인했으면 그만둔다 — 늦은 답이 새 쿠키를 지우지 않게 하고, 나갔다고 적지도 않는다.
 */
async function leaveServer(login: Login): Promise<void> {
  const { userId } = login
  if (standingOf(userId) === 'replaced') return
  const stop = new AbortController()
  login.ended.addEventListener('abort', () => stop.abort(new LoginEnded()), { once: true })
  const timer = setTimeout(() => stop.abort(new DOMException('시간 초과', 'TimeoutError')), LOGOUT_LIMIT_MS)
  await logout(stop.signal).catch(() => undefined)
  clearTimeout(timer)
  if (isCurrent(login)) noteLogout(userId)
}
