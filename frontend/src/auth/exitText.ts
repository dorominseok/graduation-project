import type { Unsaved } from '../api'

/** 로그인이 끝날 때 저장하지 못한 것이 남았으면 덧붙이는 말. 보낸 뒤라 저장됐을 수 있는 것을 저장하지 못했다고 하지 않는다 */
export const UNSAVED_TEXT: Record<Exclude<Unsaved, 'none'>, string> = {
  unsaved: '마지막 변경 사항을 저장하지 못했어요.',
  unsure: '마지막 변경 사항이 저장됐는지 확인하지 못했어요.',
}
