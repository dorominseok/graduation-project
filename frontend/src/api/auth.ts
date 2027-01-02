/**
 * 인증·프로필 엔드포인트.
 *
 * 각 함수는 호출만 담당하고 토큰 저장은 하지 않는다 — 상태 관리는 AuthProvider의
 * 일이다. 여기서 토큰까지 만지면 로그인 흐름이 두 곳에 나뉜다.
 */

import { request, stopRefresh } from './client.ts'
import type { RequestOptions } from './client.ts'
import { LoginEnded } from './errors.ts'
import { noteLogin } from './loginRecord.ts'
import { userIdOf } from './login.ts'
import type { ChangePasswordRequest, MeResponse, TokenResponse, UpdateMeRequest } from './types'

export interface SignUpBody {
  email: string
  password: string
  nickname: string
}

export interface LoginBody {
  email: string
  password: string
}

/** 마지막에 보낸 로그인 */
let signingIn: AbortController | null = null

/**
 * 로그인하는 요청. 쿠키가 이 사람의 것으로 바뀌므로 누구인지 바로 적는다. 앞의 재발급이나 앞에 누른 로그인의 답이 늦게 오면 그 쿠키가 이것을
 * 덮으므로 먼저 그만둔다.
 */
async function signIn(path: string, body: unknown): Promise<TokenResponse> {
  stopRefresh()
  signingIn?.abort(new LoginEnded())
  signingIn = new AbortController()
  const { signal } = signingIn
  const res = await request<TokenResponse>(path, { method: 'POST', body, anonymous: true, changesCookie: true, signal })
  noteLogin(userIdOf(res.accessToken))
  return res
}

/** 가입. 성공하면 곧바로 로그인 상태가 되도록 토큰이 함께 온다. */
export function signUp(body: SignUpBody): Promise<TokenResponse> {
  return signIn('/auth/signup', body)
}

/**
 * 로그인.
 *
 * 실패는 이메일이 없을 때와 비밀번호가 틀렸을 때가 같은 `INVALID_CREDENTIALS`로 온다.
 * 화면도 구분하지 말고 한 문구로 보여줘야 한다 — 구분하면 가입 여부가 드러난다.
 */
export function login(body: LoginBody): Promise<TokenResponse> {
  return signIn('/auth/login', body)
}

/**
 * 구글 로그인. 구글 창에서 받은 ID 토큰을 넘긴다.
 *
 * 처음이면 서버가 그 자리에서 가입시키고, 같은 이메일로 가입한 계정이 있으면 거기에 묶는다.
 * 응답은 로그인과 같다.
 */
export function googleLogin(credential: string): Promise<TokenResponse> {
  return signIn('/auth/google', { credential })
}

/** 로그아웃. 서버가 리프레시를 폐기하고 쿠키를 만료시킨다 */
export function logout(signal: AbortSignal): Promise<void> {
  return request<void>('/auth/logout', { method: 'POST', changesCookie: true, isSave: false, signal })
}

/** 내 프로필. */
export function getMe(options: Pick<RequestOptions, 'answerWithinMs'> = {}): Promise<MeResponse> {
  return request<MeResponse>('/users/me', options)
}

/** 프로필 부분 수정. */
export function updateMe(body: UpdateMeRequest): Promise<MeResponse> {
  return request<MeResponse>('/users/me', { method: 'PATCH', body })
}

/**
 * 비밀번호 변경.
 *
 * 성공하면 서버가 리프레시 토큰을 전부 폐기하므로 이 세션은 더 이어갈 수 없다. 쿠키는
 * 지우지 않는다(D-55). 액세스 토큰은 남은 시간 동안 유효하므로 여기서 지우지 않는다
 * — 호출부가 곧바로 `logout()`을 부르면 그 토큰으로 정상 종료하고 쿠키도 그때 지워진다.
 */
export function changePassword(body: ChangePasswordRequest): Promise<void> {
  return request<void>('/users/me/password', { method: 'PATCH', body })
}

/**
 * 회원 탈퇴. 되돌릴 수 없어 본인 확인을 다시 받는다 — 비밀번호, 또는 구글로만
 * 가입한 계정이면 구글 로그인을 한 번 더 해서 받은 ID 토큰.
 */
export function deleteMe(confirm: { password: string } | { googleCredential: string }): Promise<void> {
  return request<void>('/users/me', { method: 'DELETE', body: confirm })
}
