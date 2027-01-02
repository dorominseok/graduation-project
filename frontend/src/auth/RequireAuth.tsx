import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { tabUser } from '../api/loginRecord'
import { paths } from '../app/paths'
import { useAuth } from './auth-context'
import { Unreachable } from './Unreachable'

/**
 * 로그인이 필요한 경로를 감싸는 가드. 최종 방어선은 서버이고, 이건 화면이 401을 받고
 * 나서야 반응하는 걸 막는다.
 */
export function RequireAuth() {
  const { status, exit } = useAuth()
  const location = useLocation()

  // 부트스트랩이 끝나기 전에는 판단하지 않는다. 여기서 로그인으로 보내면
  // 새로고침할 때마다 이미 로그인한 사용자가 튕긴다.
  if (status === 'loading') return null

  // 주소는 그대로 둔다. 서버에 닿으면 가려던 곳이 열린다
  if (status === 'unreachable') return <Unreachable />

  if (status === 'anonymous') {
    // 로그인 후 원래 가려던 곳으로 돌려보내려고 위치와, 누가 보던 것인지를 남긴다. 스스로 나갔으면 남기지 않는다
    const from = { pathname: location.pathname, search: location.search }
    return <Navigate to={paths.login} state={exit?.by === 'left' ? null : { from, userId: tabUser() }} replace />
  }

  return <Outlet />
}
