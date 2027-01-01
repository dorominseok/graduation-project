import { canWriteRir } from './rir.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'

/** 쉬는 동안 RIR을 적을 세트 */
export interface QuickSet {
  card: ExerciseCard
  row: SetRow
  /** 화면의 숫자(줄 위치)와 같다 */
  setNumber: number
}

/**
 * 쉬는 동안 RIR을 적을 세트(결정 기록 D-46). **그 휴식을 부른 세트**다. 쉬고 나서 할 세트도, 가장 나중에 저장된 세트({@link justDoneOf})도
 * 아니다 — 쉬는 사이 다른 기기에서 세트를 완료하면 둘이 갈린다.
 *
 * <p>서버가 준 세트 번호로만 찾는다. 체크를 풀었다 다시 하면 {@code clientSetId}는 그대로여도 이 번호는 바뀐다. 이 기록에 없거나(지웠거나
 * 다른 날·다른 계정이거나) 지금 적을 수 없는 세트(실패·워밍업)면 null이고, 그때는 시간만 보인다. 다른 세트를 대신 고르지 않는다.
 *
 * @param doneSetId 휴식 타이머가 들고 있는 번호. 모르면 null
 */
export function quickSetOf(cards: ExerciseCard[], doneSetId: number | null): QuickSet | null {
  if (doneSetId === null) return null
  for (const card of cards) {
    const index = card.rows.findIndex((row) => row.savedId === doneSetId)
    if (index >= 0) return canWriteRir(card, card.rows[index]) ? { card, row: card.rows[index], setNumber: index + 1 } : null
  }
  return null
}
