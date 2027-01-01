import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { authApi } from '../api'
import type { MeResponse } from '../api'
import { currentLogin, endLogin, setLoginEndListener } from '../api/login'
import { noteLogout, setTabUser, tabUser } from '../api/loginRecord'
import { pendingSaves } from '../api/saves'
import * as push from '../app/push'
import { routineSaving } from '../app/routineSaving'
import { useToast } from '../components'
import { AccountChanged } from './AccountChanged'
import { AuthContext } from './auth-context'
import type { AuthStatus, LoginExit } from './auth-context'
import { noteOpened, restoreLogin, signIn, signOut } from './session'
import { withChange } from './userChange'
import type { UserChange } from './userChange'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [user, setUser] = useState<MeResponse | null>(null)
  const [exit, setExit] = useState<LoginExit | null>(null)
  const userId = user?.userId
  const { clearToasts } = useToast()
  const isLeaving = useRef(false)

  const isSignedIn = useCallback((id: number | null) => id !== null && id === currentLogin()?.userId, [])

  const enter = useCallback((me: MeResponse) => {
    setUser(me)
    setExit(null)
    setStatus('authenticated')
  }, [])

  /**
   * 로그인한 사람이 없어진다. 떠 있던 알림도 내린다 — 두면 앞 사람이 적던 RIR과 저장 실패가 로그인 화면과 다음 사람에게 보인다.
   * 고치던 루틴의 줄도 버린다. 왜 나왔는지는 로그인 화면이 알린다.
   */
  const leave = useCallback(
    (next: LoginExit) => {
      routineSaving.drop()
      clearToasts()
      setUser(null)
      setExit(next)
      setStatus('anonymous')
    },
    [clearToasts],
  )

  /**
   * 앱이 뜰 때 세션을 복구한다. 리프레시 쿠키가 살아 있으면 재발급으로 되살아나고, 없으면 비로그인이다.
   *
   * 이 탭을 쓰던 사람과 다른 사람으로 되살아났으면 열지 않고 알린다. 새로고침한 사람은 자기 화면이 다시 열린 줄 알고 이어서 적는다.
   */
  useEffect(() => {
    let cancelled = false

    const bootstrap = async () => {
      let login = null
      try {
        login = await restoreLogin()
        if (cancelled) return
        if (login === null) {
          setStatus('anonymous')
          return
        }
        const before = tabUser()
        if (before !== null && before !== login.userId) {
          endLogin('switched')
          return
        }
        setTabUser(login.userId)
        const me = await authApi.getMe()
        if (cancelled) return
        noteOpened(login)
        enter(me)
      } catch {
        // 기다리는 사이 로그인했으면 그것을 그대로 둔다
        if (cancelled || (currentLogin() !== null && currentLogin() !== login)) return
        endLogin('left')
        setStatus('anonymous')
      }
    }

    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [enter])

  /**
   * 만료됐거나 쿠키가 다른 사람의 것이 되면 API 클라이언트가 알려준다.
   *
   * 여기서 화면을 옮기지는 않는다 — 상태만 `anonymous`로 바꾸면 RequireAuth가
   * 로그인으로 보낸다. 라우터 밖에 있는 컴포넌트라 navigate를 쓸 수도 없다.
   */
  useEffect(() => {
    setLoginEndListener((end, login) => {
      // 스스로 나가는 것은 나가는 쪽이 마무리한다. 나가는 도중에 만료된 것도 그렇다 — 만료는 알릴 일이 아니다
      if (end !== 'left' && !isLeaving.current) leave({ by: end, unsaved: pendingSaves(login) })
    })
    return () => setLoginEndListener(null)
  }, [leave])

  /**
   * 같은 브라우저에서 다른 계정이 켜 둔 알림 구독이 남아 있으면 버린다 — 앞 계정의 알림이 이 기기로
   * 오지 않게. 로그아웃 없이 로그인이 만료된 뒤 다른 계정이 들어온 경우다(`app/push.ts`).
   */
  useEffect(() => {
    if (userId !== undefined) void push.releaseIfOtherUser(userId).catch(() => undefined)
  }, [userId])

  // 로그인·가입 응답은 축약 사용자 정보만 담는다. 사용자 모양을 한 가지로 유지하려고 곧바로 `GET /users/me`를 부른다({@link signIn})
  const login = useCallback(
    (email: string, password: string) => signIn(() => authApi.login({ email, password }), enter),
    [enter],
  )

  const loginWithGoogle = useCallback(
    (credential: string) => signIn(() => authApi.googleLogin(credential), enter),
    [enter],
  )

  const signUp = useCallback(
    (email: string, password: string, nickname: string) =>
      signIn(() => authApi.signUp({ email, password, nickname }), enter),
    [enter],
  )

  /**
   * 로그아웃. 실패하지 않는다 — 서버에 닿지 못해도 화면은 나간다({@link signOut}).
   *
   * 이 기기의 알림도 끈다 — 로그아웃한 계정의 알림이 이 기기로 오지 않게. 토큰이 살아 있을 때
   * 서버에서 지워야 해서 먼저 한다.
   */
  const logout = useCallback(async () => {
    isLeaving.current = true
    const unsaved = await signOut(() => push.disable({ tellServer: true }))
    isLeaving.current = false
    setTabUser(null)
    leave({ by: 'left', unsaved })
  }, [leave])

  const applyUser = useCallback((change: UserChange) => setUser((now) => withChange(now, change)), [])

  /** 탈퇴 뒤처럼 서버에 부를 대상이 없을 때. 알림 구독은 서버가 계정과 함께 지웠으니 브라우저 쪽만 지운다 */
  const resetSession = useCallback(() => {
    void push.disable({ tellServer: false }).catch(() => undefined)
    const login = currentLogin()
    if (login !== null) noteLogout(login.userId)
    endLogin('left')
    setTabUser(null)
    leave({ by: 'left', unsaved: 'none' })
  }, [leave])

  const value = useMemo(
    () => ({ status, user, exit, isSignedIn, login, loginWithGoogle, signUp, logout, applyUser, resetSession }),
    [status, user, exit, isSignedIn, login, loginWithGoogle, signUp, logout, applyUser, resetSession],
  )

  // 쿠키가 다른 사람의 것이 됐다. 앞 사람의 화면을 통째로 걷고, 다음 사람의 화면은 누른 뒤에 연다
  if (exit?.by === 'switched') return <AccountChanged unsaved={exit.unsaved} />

  return <AuthContext value={value}>{children}</AuthContext>
}
