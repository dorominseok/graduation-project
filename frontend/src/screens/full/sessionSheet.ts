import { cardKey } from './sessionPlan.ts'
import type { ExerciseCard } from './sessionPlan.ts'

/**
 * 기록 화면에 열린 창 하나. 한 번에 하나만 연다. 화면을 모른다 — `npm test`가 Node로 바로 읽는다.
 *
 * <p>창은 대상을 "몇 번째 카드"가 아니라 그 자체로 든다. 묻는 사이에도 카드는 다시 놓인다 — 다른 날의 기록이 도착하거나, 늦게 저장된 루틴에
 * 맞춘다(결정 기록 D-41). 자리로 들면 확인을 누를 때 다른 종목의 기록이 지워진다.
 */
export type Sheet =
  /** 종목 추가 */
  | { kind: 'picker' }
  /** 더 보기(⋮) */
  | { kind: 'more' }
  /** 펼친 종목의 일괄 수정. {@code card}는 {@link cardKey} */
  | { kind: 'batch'; card: string }
  /** 완료한 세트 지우기 */
  | { kind: 'removeSet'; clientSetId: string }
  /** 완료한 세트가 있는 종목 빼기 */
  | RemoveCard

export interface RemoveCard {
  kind: 'removeCard'
  recordId: number
  card: string
}

/** 지금 화면 */
export interface SheetView {
  recordId: number | null
  cards: ExerciseCard[]
  /** 펼친 종목. 목록이면 null */
  opened: ExerciseCard | null
}

/** 빼려는 종목. 다른 기록으로 바뀌었거나 지울 세트가 없어졌으면 없다 — 비슷한 것을 대신 고르지 않는다 */
export function cardToRemove({ recordId, card }: RemoveCard, view: SheetView): ExerciseCard | null {
  if (recordId !== view.recordId) return null
  return view.cards.find((it) => cardKey(it) === card && it.rows.some((row) => row.savedId !== null)) ?? null
}

/** 창이 가리키는 것이 화면에 있는지. 없으면 창을 닫는다 */
export function isAnswerable(sheet: Sheet, view: SheetView): boolean {
  switch (sheet.kind) {
    case 'removeCard':
      return cardToRemove(sheet, view) !== null
    case 'removeSet':
      return view.opened !== null && view.opened.rows.some((row) => row.clientSetId === sheet.clientSetId)
    case 'batch':
      return view.opened !== null && cardKey(view.opened) === sheet.card
    default:
      return true
  }
}
