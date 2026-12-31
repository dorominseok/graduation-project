import assert from 'node:assert/strict'
import { describe, mock, test } from 'node:test'
import type { LastPerformance, Routine, RoutineItem, WorkoutSession } from '../../api/types.ts'
import type { Draft } from './sessionDraft.ts'
import { addedRow, buildCards, emptyRow, mergeAdded, routineKeyOf, rowsFromLast, rowsFromSameDay, savedCards } from './sessionPlan.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'

const item = (id: number, plannedSets = 4, patch: Partial<RoutineItem> = {}) =>
  ({ id, exerciseId: id, exerciseName: `종목${id}`, measureType: 'WEIGHT_REPS', plannedSets, targetMin: 8, targetMax: 12, firstTime: false, removed: false, ...patch }) as RoutineItem
const routineOf = (...items: RoutineItem[]) => ({ id: 5, items }) as Routine

/** 서버의 세트. 카드는 [종목, 회차, 세트 번호들, 워밍업인지] */
const sessionOf = (...groups: [number, number, string[], boolean?][]) =>
  ({
    exercises: groups.map(([exerciseId, round, ids, isWarmup = false]) => ({
      exerciseId,
      exerciseName: `종목${exerciseId}`,
      measureType: 'WEIGHT_REPS',
      round,
      sets: ids.map((clientSetId, i) => ({ id: 100 + i, clientSetId, weightKg: 60, reps: 10, durationSec: null, isWarmup, targetReps: null, bodyWeightKg: null, recordedAt: '2026-12-27T23:50:00+09:00' })),
    })),
  }) as unknown as WorkoutSession

const row = (clientSetId: string, patch: Partial<SetRow> = {}): SetRow => ({ ...emptyRow(), clientSetId, weightKg: 60, reps: 10, ...patch })
const card = (exerciseId: number, rows: SetRow[], patch: Partial<ExerciseCard> = {}): ExerciseCard => ({
  exerciseId, round: 1, name: `종목${exerciseId}`, measureType: 'WEIGHT_REPS', routineTarget: null, rows, ...patch,
})
const draftOf = (routine: Routine | null, cards: ExerciseCard[]): Draft => ({ savedOn: '2026-12-27', routineKey: routineKeyOf(routine), cards })
const PLAN = { routineTarget: '4세트 × 8~12회' }

const last = async () => ({ sets: [{ weightKg: 50, reps: 9, durationSec: null, isWarmup: false, targetReps: null }] }) as unknown as LastPerformance
const build = async (session: WorkoutSession, routine: Routine | null, draft: Draft | null, options?: Parameters<typeof buildCards>[4]) =>
  (await buildCards(session, routine, draft, last, options)).cards
/** "1:1 2/4" — 종목:회차 한 것/모두 */
const shape = (cards: ExerciseCard[]) =>
  cards.map((it) => `${it.exerciseId}:${it.round} ${it.rows.filter((r) => r.savedId !== null).length}/${it.rows.length}`)

describe('새 줄에는 RIR과 실패 표시가 없다', () => {
  const RIR = { manualRir: 2, toFailure: true, unsavedRir: { value: 1, isUnknown: false } }
  const isBlank = (it: SetRow) => assert.deepEqual([it.manualRir, it.toFailure, it.unsavedRir, it.targetReps, it.savedId], [null, false, undefined, null, null])

  test('+ 세트 추가 — 80kg 10회에서 8회로 실패한 뒤에는 80kg 10회 일반 세트다', () => {
    const next = addedRow(row('a', { weightKg: 80, reps: 8, targetReps: 10, restSec: 120, savedId: 9, ...RIR }))
    isBlank(next)
    assert.deepEqual([next.weightKg, next.reps, next.isWarmup, next.restSec, next.edited, next.wasSaved], [80, 10, false, 120, true, false])
    assert.notEqual(next.clientSetId, 'a')
  })

  test('+ 세트 추가 — 나머지는 전과 같다. 워밍업은 잇고, 저장된 세트의 체중은 잇지 않는다', () => {
    const warm = addedRow(row('a', { isWarmup: true, bodyWeightKg: 72, manualRir: 0 }))
    isBlank(warm)
    assert.deepEqual([warm.isWarmup, warm.bodyWeightKg], [true, 72])
    assert.equal(addedRow(row('a', { savedId: 9, bodyWeightKg: 72 })).bodyWeightKg, null)
    assert.equal(addedRow(row('a', { wasSaved: true, bodyWeightKg: 72 })).bodyWeightKg, null)
    assert.deepEqual({ ...addedRow(undefined), clientSetId: '' }, { ...emptyRow(), clientSetId: '', edited: true })
  })

  test('다른 회차에 같은 종목 · 직전 기록 · 루틴 계획', async () => {
    const [same] = rowsFromSameDay([row('a', { reps: 8, targetReps: 10, bodyWeightKg: 72, isWarmup: false, restSec: 45, savedId: 9, edited: true, ...RIR })])
    isBlank(same)
    assert.deepEqual([same.reps, same.bodyWeightKg, same.restSec, same.edited], [10, null, 45, false])
    // 직전 기록에 RIR이 들어 있어도 쓰지 않는다
    const before = { weightKg: 80, reps: 8, durationSec: null, isWarmup: false, targetReps: 10, ...RIR }
    rowsFromLast([before] as unknown as LastPerformance['sets']).forEach(isBlank)
    const planned = await buildCards(sessionOf(), routineOf(item(1)), null, async () => ({ sets: [before] }) as unknown as LastPerformance)
    planned.cards[0].rows.forEach(isBlank)
  })
})

describe('저장된 세트의 RIR', () => {
  const read = (...sets: object[]) =>
    savedCards({
      exercises: [{ exerciseId: 1, exerciseName: '종목1', measureType: 'WEIGHT_REPS', round: 1, sets: sets.map((set, i) => ({ ...sessionOf([1, 1, [`s${i}`]]).exercises[0].sets[0], ...set })) }],
    } as unknown as WorkoutSession)[0].rows.map((it) => [it.manualRir, it.toFailure])

  test('서버가 준 값이다. 예전 실패 세트에 0을 만들지 않는다', () => {
    const known = (manualRir: number | null, toFailure: boolean, effectiveRir: number | null, patch = {}) => ({ manualRir, toFailure, effectiveRir, ...patch })
    assert.deepEqual(
      read(known(0, false, 0), known(null, false, null), known(2, true, 0, { targetReps: 12 }), known(null, false, null, { targetReps: 12 })),
      [[0, false], [null, false], [2, true], [null, false]],
    )
  })

  test('이전 서버의 답에는 없다. 규칙과 맞지 않는 답은 보이지 않는다', () => {
    const log = mock.method(console, 'error', () => {})
    assert.deepEqual(read({}, { manualRir: 2, toFailure: false, effectiveRir: 3 }, { manualRir: 2 }), [[null, false], [null, false], [null, false]])
    assert.equal(log.mock.callCount(), 2)
    log.mock.restore()
  })
})

describe('임시 저장으로 되살리기', () => {
  const routine = routineOf(item(1), item(2), item(3))

  test('고친 값 · 추가한 종목 · 늘리고 줄인 세트 · 순서가 그대로고, 뺀 종목은 돌아오지 않는다', async () => {
    const typed = row('b', { weightKg: 82.5, reps: 6, isWarmup: true, restSec: 150 })
    const cards = await build(
      sessionOf([1, 1, ['a']]),
      routine,
      // 3은 뺐고, 9를 넣었고, 9를 1보다 앞으로 옮겼다
      draftOf(routine, [card(9, [row('x')]), card(1, [typed, row('c'), row('d'), row('e'), row('f')], PLAN), card(2, [row('g')], PLAN)]),
    )
    assert.deepEqual(shape(cards), ['9:1 0/1', '1:1 1/6', '2:1 0/1'])
    assert.deepEqual(cards[1].rows[1], typed)
  })

  test('서버의 세트는 빠지지 않는다 — 계획보다 많아도, 임시 저장에 없는 카드여도', async () => {
    const cards = await build(
      sessionOf([1, 1, ['a', 'b', 'c', 'd', 'e', 'f']], [7, 1, ['z']]),
      routine,
      draftOf(routine, [card(1, [], PLAN), card(2, [row('g')], PLAN)]),
    )
    assert.deepEqual(shape(cards), ['1:1 6/6', '2:1 0/1', '7:1 1/1'])
    assert.deepEqual(cards[0].rows.map((it) => [it.clientSetId, it.savedId, it.weightKg]).at(-1), ['f', 105, 60])
  })

  test('저장됐는데 응답을 못 받은 줄은 두 번 나오지 않는다', async () => {
    const cards = await build(sessionOf([1, 1, ['a', 'b']]), routine, draftOf(routine, [card(1, [row('b'), row('c'), row('d')], PLAN)]))
    assert.deepEqual(shape(cards), ['1:1 2/4'])
  })

  test('종목이 같아도 회차가 다르면 따로다. GTG는 맨 뒤다', async () => {
    const cards = await build(
      sessionOf([1, 0, ['g']], [1, 1, ['a']], [1, 2, ['b']]),
      routine,
      draftOf(routine, [card(1, [row('p')], PLAN), card(1, [row('q')], { round: 2 }), card(1, [row('r'), row('s')], { round: 0 })]),
    )
    assert.deepEqual(shape(cards), ['1:1 1/2', '1:2 1/2', '1:0 1/3'])
  })

  test('루틴을 읽지 못했으면 남아 있던 그 루틴의 계획을 쓴다', async () => {
    const left = draftOf(routine, [card(1, [row('b', { weightKg: 80 })], PLAN), card(9, [row('x')])])
    const cards = await build(sessionOf([1, 1, ['a']]), null, left)
    assert.deepEqual(shape(cards), ['1:1 1/2', '9:1 0/1'])
    assert.equal(cards[0].rows[1].weightKg, 80)
  })
})

describe('서버 루틴으로 만들기', () => {
  test('4세트 가운데 한 만큼 빼고 붙인다. 워밍업은 계획에서 빼지 않는다', async () => {
    const routine = routineOf(item(1))
    for (const [done, expected] of [[0, '1:1 0/4'], [1, '1:1 1/4'], [2, '1:1 2/4'], [3, '1:1 3/4'], [4, '1:1 4/4'], [6, '1:1 6/6']] as const) {
      const ids = Array.from({ length: done }, (_, i) => `s${i}`)
      assert.deepEqual(shape(await build(sessionOf([1, 1, ids]), routine, null)), [expected])
    }
    assert.deepEqual(shape(await build(sessionOf([1, 1, ['w'], true]), routine, null)), ['1:1 1/5'])
  })

  test('루틴은 1회차에만 붙는다', async () => {
    assert.deepEqual(shape(await build(sessionOf([1, 2, ['a']], [1, 0, ['g']]), routineOf(item(1)), null)), ['1:1 0/4', '1:2 1/1', '1:0 1/1'])
  })

  test('뺀 종목은 "이 루틴으로 기록"으로 들어올 때만 돌아온다', async () => {
    const routine = routineOf(item(1), item(2))
    const left = draftOf(routine, [card(1, [row('p')], PLAN)])
    assert.deepEqual(shape(await build(sessionOf(), routine, left)), ['1:1 0/1'])
    assert.deepEqual(shape(await build(sessionOf(), routine, left, { restoreRoutine: true })), ['1:1 0/1', '2:1 0/4'])
  })
})

describe('기록을 뒤늦게 열었을 때', () => {
  const merge = (opened: ExerciseCard[], mine: ExerciseCard[]) => mergeAdded({ cards: opened, parked: [] }, mine).cards

  test('남아 있던 계획과 방금 넣은 종목을 둘 다 남긴다', () => {
    const opened = [card(1, [row('a', { savedId: 1 }), row('b', { weightKg: 80 })], PLAN), card(3, [row('g')], { round: 0 })]
    const merged = merge(opened, [card(9, [row('x')]), card(1, [row('y')]), card(1, [row('b')], { round: 2 })])
    assert.deepEqual(merged.map((it) => `${it.exerciseId}:${it.round} ${it.rows.map((r) => r.clientSetId).join('')}`), ['1:1 aby', '9:1 x', '1:2 b', '3:0 g'])
    assert.equal(merged[0].rows[1].weightKg, 80)
  })

  test('같은 줄은 한 번만. 넣은 것이 없으면 연 그대로다', () => {
    const opened = [card(1, [row('a')])]
    assert.deepEqual(merge(opened, [card(1, [row('a')])]), opened)
    assert.equal(merge(opened, []), opened)
  })

  test('루틴에서 빠진 종목을 넣은 것이면 보관한 줄도 꺼낸다', () => {
    const opened = { cards: [card(1, [row('a')], PLAN)], parked: [{ ...card(2, [row('b', { weightKg: 80 })], PLAN), planned: 4 }] }
    const merged = mergeAdded(opened, [card(2, [row('x')])])
    assert.deepEqual(merged, { cards: [opened.cards[0], card(2, [row('b', { weightKg: 80 }), row('x')])], parked: [] })
  })
})
