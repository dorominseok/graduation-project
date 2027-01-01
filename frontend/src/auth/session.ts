import { getMe, logout } from '../api/auth.ts'
import { refreshAccessToken } from '../api/client.ts'
import { atMost } from '../api/cookieTurn.ts'
import { LoginEnded } from '../api/errors.ts'
import { canStartLogin, currentLogin, endLogin, isCurrent, renewToken, startLogin, userIdOf } from '../api/login.ts'
import type { Login } from '../api/login.ts'
import { noteLogin, noteLogout, setTabUser, standingOf } from '../api/loginRecord.ts'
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
  const login = startLogin(token)
  if (standing === 'out') {
    // 로그아웃을 눌렀는데 서버에 닿지 못했던 로그인이다. 되살리지 않고 마저 끝낸다
    await leaveServer(login)
    if (isCurrent(login)) endLogin('left')
    return null
  }
  noteLogin(userId)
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
 * <p>그 사이 다른 탭에서 다른 사람이 로그인했으면 알리지 않는다. 쿠키는 그 사람의 것인데, 서버는 누구의 것인지 보지 않고 지운다. 알리는 사이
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
