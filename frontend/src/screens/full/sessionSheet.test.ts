import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { cardKey, emptyRow } from './sessionPlan.ts'
import type { ExerciseCard } from './sessionPlan.ts'
import { cardToRemove, isAnswerable } from './sessionSheet.ts'
import type { RemoveCard, SheetView } from './sessionSheet.ts'

const TODAY = 100
const YESTERDAY = 99
/** 체크한 세트와 계획 세트가 하나씩 있는 카드 */
const card = (exerciseId: number, round = 1, saved = 1): ExerciseCard => ({
  exerciseId, round, name: `종목${exerciseId}`, measureType: 'WEIGHT_REPS', routineTarget: null,
  rows: [...Array.from({ length: saved }, (_, i) => ({ ...emptyRow(), clientSetId: `${exerciseId}-${round}-${i}`, savedId: i + 1 })), emptyRow()],
})
const list = (cards: ExerciseCard[], recordId = TODAY): SheetView => ({ recordId, cards, opened: null })
const ask = (it: ExerciseCard, recordId = TODAY): RemoveCard => ({ kind: 'removeCard', recordId, card: cardKey(it) })

describe('종목 빼기를 묻는 창', () => {
  const [a, b] = [card(1), card(2)]

  test('묻는 사이 순서가 바뀌거나 앞에 다른 종목이 생겨도 고른 종목이다', () => {
    assert.equal(cardToRemove(ask(a), list([a, b])), a)
    assert.equal(cardToRemove(ask(a), list([b, a])), a)
    assert.equal(cardToRemove(ask(a), list([card(9), b, a])), a)
  })

  test('같은 종목이 다른 회차에 있어도 고른 회차다. 그 회차가 없어지면 다른 회차를 대신 고르지 않는다', () => {
    const [second, gtg] = [card(1, 2), card(1, 0)]
    assert.equal(cardToRemove(ask(a), list([second, gtg, a])), a)
    assert.equal(cardToRemove(ask(gtg), list([a, second, gtg])), gtg)
    assert.equal(cardToRemove(ask(a), list([second, gtg])), null)
  })

  test('다른 날의 기록으로 바뀌었으면 같은 종목이 있어도 묻지 않는다', () => {
    assert.equal(isAnswerable(ask(a), list([a, b], YESTERDAY)), false)
    assert.equal(isAnswerable(ask(a), { ...list([a, b]), recordId: null }), false)
  })

  test('종목이 없어졌거나 지울 세트가 남지 않았으면 묻지 않는다', () => {
    assert.equal(isAnswerable(ask(a), list([b])), false)
    assert.equal(isAnswerable(ask(a), list([card(1, 1, 0), b])), false)
    assert.equal(isAnswerable(ask(a), list([a, b])), true)
  })
})

describe('펼친 종목의 창', () => {
  const [a, b] = [card(1), card(2)]
  const opened = (it: ExerciseCard | null): SheetView => ({ ...list([a, b]), opened: it })

  test('그 종목에서 나오거나 다른 종목으로 넘기면 닫힌다', () => {
    for (const sheet of [{ kind: 'batch', card: cardKey(a) }, { kind: 'removeSet', clientSetId: '1-1-0' }] as const) {
      assert.deepEqual([a, b, null].map((it) => isAnswerable(sheet, opened(it))), [true, false, false])
    }
  })

  test('종목 추가와 더 보기는 카드가 바뀌어도 열려 있다', () => {
    for (const kind of ['picker', 'more'] as const) assert.equal(isAnswerable({ kind }, list([], YESTERDAY)), true)
  })
})
