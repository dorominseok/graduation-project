import type { MeResponse } from '../api/types.ts'

/** 누구의 무엇을 고쳤는지 */
export type UserChange = Pick<MeResponse, 'userId'> & Partial<MeResponse>

/**
 * 들고 있는 사용자에서 고친 칸만 바꾼다. 닉네임·체중·RIR 설정은 저마다 다른 때 보내서, 답을 통째로 받으면 늦게 온 앞의 답이 그 사이
 * 고친 다른 칸을 되돌린다. 기다리는 사이 다른 계정으로 들어왔으면 그대로 둔다.
 */
export function withChange(user: MeResponse | null, change: UserChange): MeResponse | null {
  return user !== null && user.userId === change.userId ? { ...user, ...change } : user
}
