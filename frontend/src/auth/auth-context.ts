import { createContext, use } from 'react'
import type { MeResponse } from '../api'
import type { UserChange } from './userChange'

/**
 * 인증 상태. `loading`은 새로고침 뒤 리프레시 쿠키로 복구하는 한 번의 왕복 동안이다 —
 * 그 사이를 `anonymous`로 보면 이미 로그인한 사용자가 로그인 화면으로 튕긴다.
 */
export type AuthStatus = 'loading' | 'authenticated' | 'anonymous'

export interface AuthContextValue {
  status: AuthStatus
  user: MeResponse | null
  /**
   * 그 사용자가 지금 로그인해 있는지. 답을 기다린 뒤에 묻는다 — 기다린 함수가 들고 있는 `user`는 보낼 때의 것이라, 그 사이
   * 로그아웃했거나 다른 계정으로 들어온 것을 모른다.
   */
  isSignedIn: (userId: number | null) => boolean
  login: (email: string, password: string) => Promise<void>
  /** 구글 로그인. 처음이면 서버가 가입까지 한다. */
  loginWithGoogle: (credential: string) => Promise<void>
  signUp: (email: string, password: string, nickname: string) => Promise<void>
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
