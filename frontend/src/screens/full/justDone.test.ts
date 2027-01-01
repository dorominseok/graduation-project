import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { afterDone, afterRemoved, DoneOrder, justDoneOf } from './justDone.ts'
import type { LastDone } from './justDone.ts'
import { emptyRow } from './sessionPlan.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'

const NOW = new Date('2026-12-31T20:00:00+09:00')
const RECORD = { id: 1, performedOn: '2026-12-31' }
const V5 = '00000000-0000-5000-8000-000000000001'
/** 완료한 세트. {@code minutes}분 전에 저장됐다 */
const done = (clientSetId: string, savedId: number, minutes: number, patch: Partial<SetRow> = {}): SetRow => ({
  ...emptyRow(), clientSetId, savedId, recordedAt: new Date(NOW.getTime() - minutes * 60_000).toISOString(), ...patch,
})
const card = (exerciseId: number, round: number, ...rows: SetRow[]): ExerciseCard => ({ exerciseId, round, name: '', measureType: 'WEIGHT_REPS', routineTarget: null, rows })
const tapped = (clientSetId: string | null, order = 1, recordId = 1): LastDone => ({ recordId, clientSetId, order })
const cards = [card(5, 1, done('a', 10, 9), done('b', 11, 3), { ...emptyRow(), clientSetId: 'c' }), card(6, 2, done('d', 9, 12))]

describe('사용자가 완료를 누른 것이 기준이다', () => {
  test('저장된 시각이 더 늦은 세트가 있어도 누른 세트다', () => {
    assert.equal(justDoneOf(RECORD, cards, tapped('a'), NOW), 'a')
    assert.equal(justDoneOf(RECORD, cards, tapped('d'), NOW), 'd')
  })

  test('답이 늦게 온 앞의 것이 나중에 누른 것을 밀어내지 않는다', () => {
    let last = afterDone(null, tapped('b', 2))
    last = afterDone(last, tapped('a', 1))
    assert.equal(last.clientSetId, 'b')
    assert.equal(afterDone(last, tapped('c', 3)).clientSetId, 'c')
  })

  test('RIR을 두지 않는 세트를 끝내도 그 앞 세트를 내세우지 않는다', () => {
    const fail = [card(5, 1, done('a', 10, 9), done('b', 11, 0, { targetReps: 10, toFailure: true }))]
    assert.equal(justDoneOf(RECORD, fail, null, NOW), 'b')
    assert.equal(justDoneOf(RECORD, fail, tapped('b'), NOW), 'b')
    const gtg = [card(5, 1, done('a', 10, 9)), card(5, 0, done('g', 12, 1))]
    assert.equal(justDoneOf(RECORD, gtg, null, NOW), 'g')
  })

  test('방금 한 세트의 체크를 풀거나 지우면 없다. 다른 세트를 지운 것은 상관없다', () => {
    const left = [card(5, 1, done('a', 10, 9))]
    assert.equal(justDoneOf(RECORD, left, afterRemoved(tapped('b'), 1, null, ['b']), NOW), null)
    assert.equal(justDoneOf(RECORD, cards, afterRemoved(tapped('b'), 1, null, ['a']), NOW), 'b')
    // 누른 것 없이 시각으로 고른 세트를 풀었을 때도 앞 세트로 넘어가지 않는다
    assert.equal(justDoneOf(RECORD, left, afterRemoved(null, 1, 'b', ['b']), NOW), null)
    assert.equal(justDoneOf(RECORD, cards, afterRemoved(null, 1, 'b', ['a']), NOW), 'b')
    // 지우는 사이 다른 세트를 끝냈다
    assert.equal(afterRemoved(tapped('c', 2), 1, 'b', ['b'])?.clientSetId, 'c')
    // 카드를 통째로 뺐다
    assert.equal(afterRemoved(tapped('b'), 1, null, ['a', 'b', 'c'])?.clientSetId, null)
  })

  test('풀었다가 다시 완료하면 그 세트다', () => {
    const last = afterDone(afterRemoved(tapped('b', 1), 1, null, ['b']), tapped('b', 2))
    assert.equal(justDoneOf(RECORD, cards, last, NOW), 'b')
  })

  test('다른 날의 기록에서 누른 것은 이 기록과 상관없다', () => {
    assert.equal(justDoneOf(RECORD, cards, tapped('x', 5, 2), NOW), 'b')
    assert.equal(justDoneOf({ id: 2, performedOn: '2026-11-01' }, [card(5, 1, done('x', 3, 60 * 24 * 60))], tapped('b'), NOW), null)
  })
})

describe('누른 것이 없을 때(처음 열기 · 새로고침)', () => {
  test('모든 카드에서 가장 나중에 저장된 세트다. 시각이 같으면 서버 번호가 큰 쪽이다', () => {
    assert.equal(justDoneOf(RECORD, cards, null, NOW), 'b')
    const tie = [card(5, 1, done('a', 22, 3), done('b', 21, 3)), card(6, 1, done('c', 20, 3))]
    assert.equal(justDoneOf(RECORD, tie, null, NOW), 'a')
    assert.equal(justDoneOf(RECORD, [...tie].reverse(), null, NOW), 'a')
  })

  test('쉰 지 30분이 넘었으면 방금이 아니다. 지난 기록과 가져온 세트에도 없다', () => {
    assert.equal(justDoneOf(RECORD, [card(5, 1, done('a', 10, 30))], null, NOW), 'a')
    assert.equal(justDoneOf(RECORD, [card(5, 1, done('a', 10, 31))], null, NOW), null)
    assert.equal(justDoneOf(RECORD, [card(5, 1, done(V5, 10, 1), done('a', 9, 5))], null, NOW), 'a')
    assert.equal(justDoneOf(RECORD, [card(5, 1, { ...emptyRow(), clientSetId: 'c' })], null, NOW), null)
  })

  test('자정을 넘긴 운동도 이어진다', () => {
    const midnight = new Date('2027-01-01T00:05:00+09:00')
    const late = card(5, 1, { ...done('a', 10, 0), recordedAt: '2026-12-31T23:58:00+09:00' }, { ...done('b', 11, 0), recordedAt: '2027-01-01T00:02:00+09:00' })
    assert.equal(justDoneOf(RECORD, [late], null, midnight), 'b')
  })
})

describe('저장된 순서와 누른 순서', () => {
  test('나중에 누른 세트가 먼저 저장됐으면, 늦게 온 앞 세트의 답은 휴식을 건드리지 않는다', () => {
    const order = new DoneOrder()
    const [first, second] = [order.press(), order.press()]
    assert.equal(order.save(second), true)
    assert.equal(order.save(first), false)
    assert.equal(order.save(order.press()), true)
  })

  test('차례대로 저장되면 모두 그 세트의 휴식이다. 저장하지 못한 것은 뒤의 것을 막지 않는다', () => {
    const order = new DoneOrder()
    assert.equal(order.save(order.press()), true)
    order.press()
    assert.equal(order.save(order.press()), true)
  })
})
