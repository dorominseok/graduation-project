import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { quickSetOf } from './quickRir.ts'
import { emptyRow } from './sessionPlan.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'
import { uncheckedRow } from './setSync.ts'

const set = (clientSetId: string, savedId: number | null, patch: Partial<SetRow> = {}): SetRow => ({ ...emptyRow(), clientSetId, savedId, ...patch })
const card = (exerciseId: number, round: number, rows: SetRow[], patch: Partial<ExerciseCard> = {}): ExerciseCard => ({
  exerciseId, round, name: `종목 ${exerciseId}`, measureType: 'WEIGHT_REPS', routineTarget: null, rows, ...patch,
})
/** [세트, 카드의 회차, 화면의 숫자] */
const found = (cards: ExerciseCard[], doneSetId: number | null) => {
  const quick = quickSetOf(cards, doneSetId)
  return quick && [quick.row.clientSetId, quick.card.round, quick.setNumber]
}

describe('휴식을 부른 세트에만 적는다', () => {
  const cards = [
    card(5, 1, [set('w', 10, { isWarmup: true }), set('a', 11), set('b', 12), set('c', null)]),
    card(5, 2, [set('d', 13), set('e', null)]),
    card(6, 1, [set('f', 14)]),
  ]

  test('같은 종목의 다른 회차와 다른 종목을 가른다. 숫자는 워밍업까지 센 화면의 줄이다', () => {
    assert.deepEqual(found(cards, 11), ['a', 1, 2])
    assert.deepEqual(found(cards, 12), ['b', 1, 3])
    assert.deepEqual(found(cards, 13), ['d', 2, 1])
    assert.deepEqual(found(cards, 14), ['f', 1, 1])
  })

  test('모르면 고르지 않는다 — 이전 판이 남긴 타이머, 쉬지 않는 세트를 완료한 뒤', () => {
    assert.equal(quickSetOf(cards, null), null)
  })

  test('그 세트가 이 기록에 없으면 최근 세트로 대신하지 않는다 — 지운 세트, 다른 날, 다른 계정', () => {
    assert.equal(quickSetOf(cards, 99), null)
    const removed = [card(5, 1, [set('a', 11, { recordedAt: new Date().toISOString() })])]
    assert.equal(quickSetOf(removed, 12), null)
    assert.equal(quickSetOf([], 12), null)
  })

  test('체크를 풀었다 다시 하면 전 휴식의 세트가 아니다', () => {
    const row = set('a', 11)
    const unchecked = { ...row, ...uncheckedRow(row) }
    assert.equal(unchecked.clientSetId, 'a')
    assert.equal(quickSetOf([card(5, 1, [unchecked])], 11), null)
    const rechecked = [card(5, 1, [{ ...unchecked, savedId: 20 }])]
    assert.equal(quickSetOf(rechecked, 11), null)
    assert.deepEqual(found(rechecked, 20), ['a', 1, 1])
  })

  test('직접 적을 수 없는 세트에는 두지 않는다 — 실패, 예전 실패, 워밍업, GTG, 시간', () => {
    const one = (patch: Partial<SetRow>, cardPatch: Partial<ExerciseCard> = {}) => quickSetOf([card(5, 1, [set('a', 11, patch), set('b', 12)], cardPatch)], 11)
    assert.equal(one({ targetReps: 10, toFailure: true }), null)
    assert.equal(one({ targetReps: 10 }), null)
    assert.equal(one({ isWarmup: true }), null)
    assert.equal(one({}, { round: 0 }), null)
    assert.equal(one({}, { measureType: 'TIME' }), null)
    // 쉬는 사이 일반 세트로 되돌리면 다시 적을 수 있다
    assert.equal(one({ targetReps: null })?.row.clientSetId, 'a')
    assert.equal(one({}, { measureType: 'BODYWEIGHT_REPS' })?.row.clientSetId, 'a')
  })
})
