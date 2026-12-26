import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { Routine } from '../../api/types'
import { heroRoutine, nextShown, withAnswer } from './homeDay.ts'
import type { Counts, DayRoutine, Shown } from './homeDay.ts'

const SUN = '2026-12-27'
const MON = '2026-12-28'

const counts = (day: string): Counts => ({ day, month: 5, total: 5, week: [], recent: [] })
const routine = (id: number, rating: string | null = null) => ({ id, feedback: { rating } }) as unknown as Routine
const of = (day: string, value: DayRoutine['value']): DayRoutine => ({ day, value })

const sunday: Shown = { counts: counts(SUN), routine: of(SUN, routine(1)) }
const mondayCounts = counts(MON)
const mondayRoutine = of(MON, routine(2))

/** 월요일이 된 뒤 받은 것. 못 받은 것은 전날 것이 남는다 */
const load = (got: { counts?: Counts; lost?: boolean; routine?: DayRoutine }, shown: Shown | null = sunday) =>
  nextShown(MON, shown, {
    counts: got.counts ?? shown?.counts ?? null,
    countsLostOn: got.lost ? MON : null,
    routine: got.routine ?? shown?.routine ?? null,
  })

describe('새 날의 것으로 바꾸는 때', () => {
  test('둘 다 왔을 때 한 번에 바꾼다', () => {
    assert.equal(load({}), sunday)
    assert.equal(load({ counts: mondayCounts }), sunday)
    assert.equal(load({ routine: mondayRoutine }), sunday)
    assert.deepEqual(load({ counts: mondayCounts, routine: mondayRoutine }), {
      counts: mondayCounts,
      routine: mondayRoutine,
    })
  })

  test('횟수만 못 받았으면 루틴만 바꾼다. 오늘 루틴이 없다는 답도 받은 것이다', () => {
    assert.deepEqual(load({ lost: true, routine: mondayRoutine }), { counts: sunday.counts, routine: mondayRoutine })
    const none = of(MON, null)
    assert.deepEqual(load({ lost: true, routine: none }), { counts: sunday.counts, routine: none })
  })

  test('횟수를 못 받았어도 루틴이 올 때까지는 기다린다', () => {
    assert.equal(load({ lost: true }), sunday)
  })

  test('루틴만 못 받았으면 횟수를 바꾸고 전날 루틴은 내린다', () => {
    const lost = of(MON, undefined)
    assert.deepEqual(load({ counts: mondayCounts, routine: lost }), { counts: mondayCounts, routine: lost })
  })

  test('둘 다 못 받았으면 전날 것을 그대로 둔다', () => {
    assert.equal(load({ lost: true, routine: of(MON, undefined) }), sunday)
  })

  test('못 받았던 것을 뒤에 받으면 다 새 날의 것이 된다', () => {
    const routineOnly = load({ lost: true, routine: mondayRoutine })
    assert.deepEqual(load({ counts: mondayCounts, lost: true, routine: mondayRoutine }, routineOnly), {
      counts: mondayCounts,
      routine: mondayRoutine,
    })
    const nothing = load({ lost: true, routine: of(MON, undefined) })
    assert.deepEqual(load({ counts: mondayCounts, lost: true, routine: mondayRoutine }, nothing), {
      counts: mondayCounts,
      routine: mondayRoutine,
    })
  })

  test('어제 못 받은 것은 오늘과 상관없다', () => {
    const got = { counts: sunday.counts, countsLostOn: SUN, routine: mondayRoutine }
    assert.equal(nextShown(MON, sunday, got), sunday)
  })

  test('처음 들어왔는데 횟수를 못 받았으면 보일 것이 없다', () => {
    assert.equal(load({ lost: true, routine: mondayRoutine }, null), null)
  })

  test('바뀐 것이 없으면 같은 것을 돌려준다', () => {
    const shown = load({ counts: mondayCounts, routine: mondayRoutine })
    assert.equal(load({ counts: mondayCounts, routine: mondayRoutine }, shown), shown)
  })
})

describe('답하던 루틴', () => {
  const replying = sunday.routine

  test('다른 루틴이 와도 답이 끝날 때까지 남는다', () => {
    assert.equal(heroRoutine({ counts: mondayCounts, routine: mondayRoutine }, replying), replying)
    assert.equal(heroRoutine({ counts: mondayCounts, routine: of(MON, null) }, replying), replying)
    assert.equal(heroRoutine({ counts: mondayCounts, routine: mondayRoutine }, null), mondayRoutine)
  })

  test('같은 루틴을 다시 받았으면 새것이다 — 해외의 자정에는 오늘 루틴이 그대로다', () => {
    const again = of(MON, routine(1))
    assert.equal(heroRoutine({ counts: mondayCounts, routine: again }, replying), again)
  })

  test('답은 그 루틴에만 적는다', () => {
    const answered = routine(1, 'BAD')
    assert.equal(withAnswer(sunday.routine, answered).value, answered)
    assert.equal(withAnswer(mondayRoutine, answered), mondayRoutine)
    const none = of(MON, null)
    assert.equal(withAnswer(none, answered), none)
  })
})
