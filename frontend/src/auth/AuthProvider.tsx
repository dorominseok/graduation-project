import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { authApi } from '../api'
import type { MeResponse, TokenResponse } from '../api'
import { currentLogin, endIfChanged, endLogin, setLoginEndListener } from '../api/login'
import { noteLogout, setTabUser, signedIn, standingOf, tabUser } from '../api/loginRecord'
import { watchLogin } from '../api/loginWatch'
import { pendingSaves } from '../api/saves'
import * as push from '../app/push'
import { routineSaving } from '../app/routineSaving'
import { useToast } from '../components'
import { AccountChanged } from './AccountChanged'
import { AuthContext } from './auth-context'
import type { AuthStatus, LoginExit } from './auth-context'
import { UNSAVED_TEXT } from './exitText'
import { keepReconnecting } from './reconnect'
import type { Reconnecting } from './reconnect'
import { followOther, noteDead, openByCookie, signIn, signOut } from './session'
import { withChange } from './userChange'
import type { UserChange } from './userChange'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [user, setUser] = useState<MeResponse | null>(null)
  const [exit, setExit] = useState<LoginExit | null>(null)
  /** 로그인을 눌렀다가 실패한 횟수. 그 사이 다른 탭에서 바뀐 것을 다시 본다 */
  const [failures, setFailures] = useState(0)
  const [reconnecting, setReconnecting] = useState<Reconnecting>({ isTrying: false, isAutomatic: true, isOffline: false })
  const pressReconnect = useRef<(() => void) | null>(null)
  const isUnreachable = status === 'unreachable'
  const userId = user?.userId
  const { clearToasts, showToast } = useToast()
  const isLeaving = useRef(false)
  /** 로그인이 끝나는 순간에 아직 보내지 않은 루틴 수정이 있었다. 끝나면 줄이 비어 나중에는 알 수 없다 */
  const hasLostEdits = useRef(false)

  const isSignedIn = useCallback((id: number | null) => id !== null && id === currentLogin()?.userId, [])

  const enter = useCallback((me: MeResponse) => {
    setUser(me)
    setExit(null)
    setStatus('authenticated')
  }, [])

  /**
   * 로그인한 사람이 없어진다. 떠 있던 알림도 내린다 — 두면 앞 사람이 적던 RIR과 저장 실패가 로그인 화면과 다음 사람에게 보인다.
   * 고치던 루틴의 줄도 버린다. 왜 나왔는지는 로그인 화면이 알린다.
   *
   * 나온 뒤에 까닭이 바뀌어도(로그인 화면에 있는데 다른 사람이 로그인했다) 저장하지 못한 것은 다시 로그인할 때까지 알린다.
   */
  const leave = useCallback(
    ({ by, unsaved }: LoginExit) => {
      routineSaving.drop()
      clearToasts()
      setUser(null)
      setExit((before) => ({ by, unsaved: unsaved === 'none' ? (before?.unsaved ?? 'none') : unsaved }))
      setStatus('anonymous')
    },
    [clearToasts],
  )

  /**
   * 쿠키로 연다({@link openByCookie}). 리프레시 쿠키가 살아 있으면 되살아나고, 없으면 비로그인이다. 서버의 답을 받지 못했으면 로그인
   * 화면으로 보내지 않고, 닿을 때까지 다시 해 본다.
   */
  const open = useCallback(async () => {
    const opened = await openByCookie(enter)
    if (opened === 'opened') return true
    // 그 사이 로그인했으면 그대로 둔다
    setStatus((now) => (now === 'authenticated' ? now : opened === 'unsure' ? 'unreachable' : 'anonymous'))
    // 이 탭을 쓰던 사람이 다른 탭에서 나갔다. 여기서 나갔으면 누가 쓰던 탭인지 지워져 있다
    const before = tabUser()
    const by = opened === 'expired' ? 'expired' : opened === 'none' && before !== null && standingOf(before) === 'out' ? 'out' : null
    // 까닭을 이미 알렸으면 그대로 둔다
    if (by !== null) setExit((now) => now ?? { by, unsaved: 'none' })
    return false
  }, [enter])

  // 앱이 뜰 때 세션을 복구한다
  useEffect(() => {
    const start = async () => void (await open())
    void start()
  }, [open])

  useEffect(() => {
    if (!isUnreachable) return
    const { press, stop } = keepReconnecting(window, open, setReconnecting)
    pressReconnect.current = press
    return () => {
      stop()
      pressReconnect.current = null
    }
  }, [isUnreachable, open])
  const reconnect = useCallback(() => pressReconnect.current?.(), [])

  /**
   * 만료됐거나 다른 탭에서 로그인이 바뀌면 API 클라이언트가 알려준다.
   *
   * 여기서 화면을 옮기지는 않는다 — 상태만 `anonymous`로 바꾸면 RequireAuth가
   * 로그인으로 보낸다. 라우터 밖에 있는 컴포넌트라 navigate를 쓸 수도 없다.
   */
  useEffect(() => {
    setLoginEndListener((end, login) => {
      hasLostEdits.current = routineSaving.hasUnsent
      // 스스로 나가는 것은 나가는 쪽이 마무리한다. 나가는 도중에 만료된 것도 그렇다 — 만료는 알릴 일이 아니다
      if (end === 'left' || isLeaving.current) return
      if (end === 'expired') noteDead()
      const unsaved = hasLostEdits.current ? 'unsaved' : pendingSaves(login)
      leave({ by: end, unsaved })
      if (end !== 'again') return
      // 같은 사람이 나갔다가 다시 들어와 있다. 로그인 화면을 거치지 않고 보던 곳을 새 로그인으로 연다
      setStatus('loading')
      void open().then((isOpened) => {
        if (isOpened && unsaved !== 'none') showToast({ message: UNSAVED_TEXT[unsaved], tone: 'danger' })
      })
    })
    return () => setLoginEndListener(null)
  }, [leave, open, showToast])

  /**
   * 다른 탭에서 로그인이 바뀌었을 수 있다(결정 기록 D-59). 로그인해 있으면 그것이 이어지는지 보고, 로그인 화면이거나 서버에 닿지 못하고
   * 있으면 다른 탭의 로그인을 따라간다.
   *
   * 읽기만 하고 아무것도 적지 않아서 탭끼리 주고받기를 되풀이하지 않는다. 뒤에 있는 탭은 돌아올 때 연다 — 여러 탭이 한꺼번에
   * 재발급하지 않게. 상태가 바뀐 뒤에도 한 번 본다 — 나간 것과 다시 들어온 것이 잇달아 오면 뒤의 것은 화면이 바뀌기 전에 지나간다.
   */
  useEffect(() => {
    const check = () => {
      const login = currentLogin()
      if (login !== null) {
        endIfChanged(login)
        return
      }
      if (status !== 'anonymous' && status !== 'unreachable') return
      const isTold = exit?.by === 'switched'
      const follow = followOther()
      if (follow === 'open' && document.visibilityState === 'visible') void open()
      if (follow === 'tell' && !isTold) leave({ by: 'switched', unsaved: 'none' })
      // 안내가 떠 있거나 서버에 닿지 못하는 동안 그 사람도 나갔다
      if ((isTold || status === 'unreachable') && signedIn() === null) leave({ by: 'out', unsaved: 'none' })
    }
    queueMicrotask(check)
    return watchLogin(check)
  }, [status, exit, failures, open, leave])

  /**
   * 같은 브라우저에서 다른 계정이 켜 둔 알림 구독이 남아 있으면 버린다 — 앞 계정의 알림이 이 기기로
   * 오지 않게. 로그아웃 없이 로그인이 만료된 뒤 다른 계정이 들어온 경우다(`app/push.ts`).
   */
  useEffect(() => {
    if (userId !== undefined) void push.releaseIfOtherUser(userId).catch(() => undefined)
  }, [userId])

  // 로그인·가입 응답은 축약 사용자 정보만 담는다. 사용자 모양을 한 가지로 유지하려고 곧바로 `GET /users/me`를 부른다({@link signIn})
  const signInBy = useCallback(
    async (send: () => Promise<TokenResponse>) => {
      try {
        return await signIn(send, enter)
      } catch (err) {
        setFailures((count) => count + 1)
        throw err
      }
    },
    [enter],
  )

  const login = useCallback(
    (email: string, password: string) => signInBy(() => authApi.login({ email, password })),
    [signInBy],
  )

  const loginWithGoogle = useCallback(
    (credential: string) => signInBy(() => authApi.googleLogin(credential)),
    [signInBy],
  )

  const signUp = useCallback(
    (email: string, password: string, nickname: string) => signInBy(() => authApi.signUp({ email, password, nickname })),
    [signInBy],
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
    leave({ by: 'left', unsaved: hasLostEdits.current ? 'unsaved' : unsaved })
  }, [leave])

  const applyUser = useCallback((change: UserChange) => setUser((now) => withChange(now, change)), [])

  /** 탈퇴 뒤처럼 서버에 부를 대상이 없을 때. 알림 구독은 서버가 계정과 함께 지웠으니 브라우저 쪽만 지운다 */
  const resetSession = useCallback(() => {
    void push.disable({ tellServer: false }).catch(() => undefined)
    const login = currentLogin()
    if (login !== null) noteLogout(login.userId)
    routineSaving.drop()
    endLogin('left')
    setTabUser(null)
    leave({ by: 'left', unsaved: 'none' })
  }, [leave])

  const value = useMemo(
    () => ({ status, user, exit, reconnecting, reconnect, isSignedIn, login, loginWithGoogle, signUp, logout, applyUser, resetSession }),
    [status, user, exit, reconnecting, reconnect, isSignedIn, login, loginWithGoogle, signUp, logout, applyUser, resetSession],
  )

  // 쿠키가 다른 사람의 것이 됐다. 앞 사람의 화면을 통째로 걷고, 다음 사람의 화면은 누른 뒤에 연다
  if (exit?.by === 'switched') return <AccountChanged unsaved={exit.unsaved} />

  return <AuthContext value={value}>{children}</AuthContext>
}
