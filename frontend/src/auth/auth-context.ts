import { createContext, use } from 'react'
import type { MeResponse, Unsaved } from '../api'
import type { LoginEnd } from '../api/login'
import type { Reconnecting } from './reconnect'
import type { UserChange } from './userChange'

/**
 * 인증 상태. `loading`은 새로고침 뒤 리프레시 쿠키로 복구하는 한 번의 왕복 동안이다 —
 * 그 사이를 `anonymous`로 보면 이미 로그인한 사용자가 로그인 화면으로 튕긴다.
 *
 * `unreachable`은 그 왕복에서 서버의 답을 받지 못한 것이다. 로그인이 없는 것이 아니라 아직 모르는 것이라 로그인 화면으로 보내지 않는다
 * (결정 기록 D-60). 이 브라우저에 로그인해 있는 사람이 있을 때만 그렇다.
 */
export type AuthStatus = 'loading' | 'authenticated' | 'anonymous' | 'unreachable'

/** 로그인이 어떻게 끝났는지. 로그인 화면이 알리고, 로그인한 뒤 어디로 갈지도 이것으로 정한다 */
export interface LoginExit {
  by: LoginEnd
  /** 그때 저장하지 못한 것이 남았는지 */
  unsaved: Unsaved
}

/** 로그인한 결과 */
export interface SignedIn {
  userId: number
  /** 이 앱을 다른 사람이 쓰고 있었다. 아직 로그인하지 않았고, 앱을 새로 열면({@link reopenApp}) 된다 */
  mustReopen: boolean
}

export interface AuthContextValue {
  status: AuthStatus
  user: MeResponse | null
  /** 이 앱을 연 뒤에 로그인이 끝난 적이 있으면 그것. 로그인하면 없어진다 */
  exit: LoginExit | null
  /** `unreachable`일 때 다시 해 보는 것이 어떻게 되고 있는지 */
  reconnecting: Reconnecting
  /** 바로 다시 해 본다 */
  reconnect: () => void
  /**
   * 그 사용자가 지금 로그인해 있는지. 답을 기다린 뒤에 묻는다 — 기다린 함수가 들고 있는 `user`는 보낼 때의 것이라, 그 사이
   * 로그아웃했거나 다른 계정으로 들어온 것을 모른다.
   */
  isSignedIn: (userId: number | null) => boolean
  login: (email: string, password: string) => Promise<SignedIn>
  /** 구글 로그인. 처음이면 서버가 가입까지 한다. */
  loginWithGoogle: (credential: string) => Promise<SignedIn>
  signUp: (email: string, password: string, nickname: string) => Promise<SignedIn>
  /** 밀린 저장을 잠깐 기다린 뒤 나간다. 실패하지 않는다 */
  logout: () => Promise<void>
  /**
   * 서버 호출 없이 화면 상태만 비운다.
   *
   * 탈퇴처럼 계정 자체가 사라져 로그아웃을 부를 대상이 없을 때 쓴다.
   */
  resetSession: () => void
  /** 프로필·설정을 고친 뒤 화면 상태를 맞춘다. 서버의 답에서 고친 칸만 넘긴다. */
  applyUser: (change: UserChange) => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = use(AuthContext)
  if (!ctx) throw new Error('useAuth는 AuthProvider 안에서만 쓸 수 있다')
  return ctx
}
