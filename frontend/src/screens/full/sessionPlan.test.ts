import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { LastPerformance, Routine, RoutineItem, WorkoutSession } from '../../api/types.ts'
import type { Draft } from './sessionDraft.ts'
import { buildCards, emptyRow, isPlanTouched, mergeAdded, refit, routineKeyOf } from './sessionPlan.ts'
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
const build = (session: WorkoutSession, routine: Routine | null, draft: Draft | null, options?: Parameters<typeof buildCards>[4]) =>
  buildCards(session, routine, draft, last, options)
/** "1:1 2/4" — 종목:회차 한 것/모두 */
const shape = (cards: ExerciseCard[]) =>
  cards.map((it) => `${it.exerciseId}:${it.round} ${it.rows.filter((r) => r.savedId !== null).length}/${it.rows.length}`)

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
    const cards = await build(sessionOf([1, 1, ['a']]), null, left, { planKey: left.routineKey })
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

  test('루틴이 바뀌었으면 계획을 다시 만들고, 직접 추가한 종목은 남긴다', async () => {
    const cards = await build(sessionOf(), routineOf(item(1, 3), item(2)), draftOf(routineOf(item(1), item(2)), [card(1, [row('p')], PLAN), card(9, [row('x', { reps: 3 })])]))
    assert.deepEqual(shape(cards), ['1:1 0/3', '2:1 0/4', '9:1 0/1'])
    assert.equal(cards[2].rows[0].reps, 3)
  })

  test('뺀 종목은 "이 루틴으로 기록"으로 들어올 때만 돌아온다', async () => {
    const routine = routineOf(item(1), item(2))
    const left = draftOf(routine, [card(1, [row('p')], PLAN)])
    assert.deepEqual(shape(await build(sessionOf(), routine, left)), ['1:1 0/1'])
    assert.deepEqual(shape(await build(sessionOf(), routine, left, { restoreRoutine: true })), ['1:1 0/1', '2:1 0/4'])
  })
})

describe('기록을 뒤늦게 열었을 때', () => {
  test('남아 있던 계획과 방금 넣은 종목을 둘 다 남긴다', () => {
    const opened = [card(1, [row('a', { savedId: 1 }), row('b', { weightKg: 80 })], PLAN), card(3, [row('g')], { round: 0 })]
    const merged = mergeAdded(opened, [card(9, [row('x')]), card(1, [row('y')]), card(1, [row('b')], { round: 2 })])
    assert.deepEqual(merged.map((it) => `${it.exerciseId}:${it.round} ${it.rows.map((r) => r.clientSetId).join('')}`), ['1:1 aby', '9:1 x', '1:2 b', '3:0 g'])
    assert.equal(merged[0].rows[1].weightKg, 80)
  })

  test('같은 줄은 한 번만. 넣은 것이 없으면 연 그대로다', () => {
    const opened = [card(1, [row('a')])]
    assert.deepEqual(mergeAdded(opened, [card(1, [row('a')])]), opened)
    assert.equal(mergeAdded(opened, []), opened)
  })
})

describe('늦게 저장된 루틴에 맞추기', () => {
  const before = routineOf(item(1), item(2), item(3))
  const names = (cards: ExerciseCard[]) => cards.map((it) => `${it.exerciseId}:${it.round}`)
  /** 연 카드와, 바뀐 루틴으로 다시 만든 카드. 임시 저장에는 {@code now}가 남아 있다 */
  const reopen = async (session: WorkoutSession, after: Routine, change: (opened: ExerciseCard[]) => ExerciseCard[] = (it) => it) => {
    const opened = await build(session, before, null)
    const now = change(opened)
    return { opened, now, rebuilt: await build(session, after, draftOf(before, now)) }
  }

  test('기록한 종목을 루틴에서 뺐어도 카드의 순서가 바뀌지 않는다 — 다시 만들기만 하면 맨 뒤로 간다', async () => {
    const { opened, now, rebuilt } = await reopen(sessionOf([1, 1, ['a']], [2, 1, ['b', 'c']]), routineOf(item(1, 4, { removed: true }), item(2), item(3)))
    assert.deepEqual(shape(rebuilt), ['2:1 2/4', '3:1 0/4', '1:1 1/1'])
    assert.deepEqual(shape(refit(opened, now, rebuilt)), ['1:1 1/1', '2:1 2/4', '3:1 0/4'])
  })

  test('바꾼 종목은 바꾼 자리에 들어간다. 기록이 있는 옛 종목은 그 뒤에 남는다', async () => {
    const swap = (...ids: number[]) => routineOf(...ids.map((exerciseId, i) => item(i + 1, 4, { exerciseId })))
    const first = await reopen(sessionOf([1, 1, ['a']]), swap(9, 2, 3))
    assert.deepEqual(names(refit(first.opened, first.now, first.rebuilt)), ['9:1', '1:1', '2:1', '3:1'])
    const middle = await reopen(sessionOf(), swap(1, 9, 3))
    assert.deepEqual(names(refit(middle.opened, middle.now, middle.rebuilt)), ['1:1', '9:1', '3:1'])
  })

  test('끌어서 바꾼 순서가 남는다', async () => {
    const { opened, now, rebuilt } = await reopen(sessionOf(), routineOf(item(1), item(2, 6), item(3)), ([a, b, c]) => [c, a, b])
    assert.equal(isPlanTouched(opened, now), false)
    assert.deepEqual(shape(refit(opened, now, rebuilt)), ['3:1 0/4', '1:1 0/4', '2:1 0/6'])
  })

  test('연 뒤에 더한 종목은 회차 · GTG · 적은 값 · 체크 · 자리가 그대로다. 같은 종목이 루틴에 있어도 회차가 다르면 섞이지 않는다', async () => {
    const gtg = card(2, [row('x', { savedId: 7, reps: 5 }), row('y', { reps: 3 })], { round: 0 })
    const second = card(8, [row('z', { weightKg: 22.5 })], { round: 2 })
    const top = card(9, [row('w')])
    const { opened, now, rebuilt } = await reopen(
      sessionOf([2, 0, ['x']]),
      routineOf(item(1), item(2, 4, { removed: true }), item(3)),
      ([a, b, c]) => [a, top, b, c, second, gtg],
    )
    const cards = refit(opened, now, rebuilt)
    assert.deepEqual(names(cards), ['1:1', '9:1', '3:1', '8:2', '2:0'])
    assert.deepEqual([cards[1], cards[3], cards[4]], [top, second, gtg])
  })

  test('임시 저장을 못 했어도 더한 종목이 남는다', async () => {
    const session = sessionOf()
    const opened = await build(session, before, null)
    const added = card(9, [row('w')], { round: 0 })
    const rebuilt = await build(session, routineOf(item(1), item(2)), null)
    assert.deepEqual(names(refit(opened, [...opened, added], rebuilt)), ['1:1', '2:1', '9:0'])
  })

  test('더한 종목이 새 루틴에도 있으면 그 계획에 적은 줄을 더한다', async () => {
    const mine = card(9, [row('w', { weightKg: 33 })])
    const { opened, now, rebuilt } = await reopen(sessionOf(), routineOf(item(1), item(2), item(3, 4, { exerciseId: 9 })), (it) => [...it, mine])
    const cards = refit(opened, now, rebuilt)
    assert.deepEqual(shape(cards), ['1:1 0/4', '2:1 0/4', '9:1 0/5'])
    assert.equal(cards[2].rows.filter((it) => it.clientSetId === 'w' && it.weightKg === 33).length, 1)
  })

  test('여기서 뺀 종목은 새 루틴에 있어도 되살리지 않는다. 뺀 자리에 새로 바꾼 종목은 들어온다', async () => {
    const { opened, now, rebuilt } = await reopen(sessionOf(), routineOf(item(1, 4, { exerciseId: 9 }), item(2), item(3, 6)), ([, , c]) => [c])
    assert.equal(isPlanTouched(opened, now), false)
    assert.deepEqual(shape(refit(opened, now, rebuilt)), ['9:1 0/4', '3:1 0/6'])
  })

  test('연 카드의 값을 고치거나 체크했으면 맞추지 않는다. 더하고 빼고 옮긴 것은 아니다', async () => {
    const opened = await build(sessionOf([1, 1, ['a']]), before, null)
    const [a, b, c] = opened
    assert.equal(isPlanTouched(opened, [a, b, c]), false)
    assert.equal(isPlanTouched(opened, [c, card(9, []), a, b]), false)
    assert.equal(isPlanTouched(opened, [a, { ...b }, c]), true)
    assert.equal(isPlanTouched(opened, [c, a]), false)
    assert.equal(isPlanTouched(opened, [a, c, { ...b }]), true)
  })
})
