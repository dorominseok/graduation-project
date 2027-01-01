import { paths } from '../../app/paths.ts'

/** RequireAuth가 남겨둔 "원래 가려던 곳"과, 그것을 보던 사람 */
interface LoginState {
  from?: { pathname?: string; search?: string }
  /** 모르면 null — 링크를 눌러 처음 들어왔다 */
  userId?: number | null
}

/**
 * 로그인한 사람이 갈 곳. 없으면 홈.
 *
 * <p>보던 곳은 보던 사람에게만 돌려준다(결정 기록 D-53). 다른 사람이 로그인했으면 앞 사람의 기록 주소를 열지 않고 홈으로 간다. 그룹 초대는
 * 누구의 것도 아니라서 누가 로그인해도 참여 화면으로 간다.
 */
export function redirectTarget(state: unknown, userId: number): string {
  const { from, userId: viewer = null } = (state ?? {}) as LoginState
  if (!from?.pathname) return paths.home
  const canReturn = viewer === null || viewer === userId || isInvite(from.pathname)
  return canReturn ? from.pathname + (from.search ?? '') : paths.home
}

/**
 * 그룹 초대 링크를 눌렀다가 로그인 화면으로 왔는가. 그렇다면 로그인·가입 뒤 참여 화면으로
 * 이어진다는 걸 알려준다 — 처음 쓰는 사람은 링크를 눌렀는데 로그인이 나와 헷갈린다.
 */
export function cameFromInvite(state: unknown): boolean {
  return isInvite((state as LoginState | null)?.from?.pathname ?? '')
}

function isInvite(pathname: string): boolean {
  return pathname.startsWith('/join/')
}
