import { logout } from '../api/auth.ts'
import { refreshAccessToken } from '../api/client.ts'
import { atMost } from '../api/cookieTurn.ts'
import { currentLogin, endLogin, isCurrent, startLogin, userIdOf } from '../api/login.ts'
import type { Login } from '../api/login.ts'
import { noteLogin, noteLogout, standingOf } from '../api/loginRecord.ts'
import { finishSaves, unfinishedSaves } from '../api/saves.ts'
import type { Unsaved } from '../api/saves.ts'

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
    endLogin('left')
    return null
  }
  noteLogin(userId)
  return login
}

/**
 * 나간다. 밀린 저장을 기다리고, 서버에 알리고, 로그인을 끝낸다. 어느 것이 막혀도 정한 시간 안에 끝난다 — 눌렀는데 로그인된 채로 남는 것이
 * 더 나쁘다.
 *
 * @param before 로그인이 살아 있을 때 해야 하는 일. 저장을 기다리는 동안 함께 한다
 * @return 저장하지 못한 것이 남았는지
 */
export async function signOut(before: () => Promise<unknown>): Promise<Unsaved> {
  const login = currentLogin()
  if (login === null) return 'none'
  await Promise.all([finishSaves(login, SAVE_WAIT_MS), atMost(SAVE_WAIT_MS, before())])
  await leaveServer(login)
  const unsaved = unfinishedSaves(login)
  if (isCurrent(login)) endLogin('left')
  return unsaved
}

/**
 * 서버에 로그아웃을 알린다. 닿지 못하면 쿠키가 남는데 화면은 그것을 지울 수 없다 — 나갔다고 적어 두고 그 사람이 다음에 열 때 마저 한다.
 *
 * <p>그 사이 다른 탭에서 다른 사람이 로그인했으면 알리지 않는다. 쿠키는 그 사람의 것인데, 서버는 누구의 것인지 보지 않고 지운다.
 */
async function leaveServer({ userId }: Login): Promise<void> {
  if (standingOf(userId) === 'replaced') return
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(new DOMException('시간 초과', 'TimeoutError')), LOGOUT_LIMIT_MS)
  await logout(stop.signal).catch(() => undefined)
  clearTimeout(timer)
  noteLogout(userId)
}
