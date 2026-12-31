import assert from 'node:assert/strict'
import { beforeEach, describe, mock, test } from 'node:test'
import type { WorkoutSession } from '../../api/types.ts'
import type { Draft } from './sessionDraft.ts'
import { emptyRow, savedCards } from './sessionPlan.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'
import { dropRirs, isFirstUnsupported, keepRir, keptRirs, leftRirs, rirSupported, withUnsaved } from './unsavedRir.ts'

class FakeStorage {
  items = new Map<string, string>()
  blocked = false
  get length() {
    return this.items.size
  }
  key = (index: number) => [...this.items.keys()][index] ?? null
  getItem = (key: string) => this.items.get(key) ?? null
  setItem = (key: string, value: string) => {
    if (this.blocked) throw new Error('QuotaExceededError')
    this.items.set(key, value)
  }
  removeItem = (key: string) => void this.items.delete(key)
}
let storage = new FakeStorage()
const setNow = (time: string) => mock.timers.setTime(new Date(time).getTime())

beforeEach(() => {
  storage = new FakeStorage()
  Object.assign(globalThis, { localStorage: storage })
  mock.timers.reset()
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T19:00:00+09:00') })
})

/** 서버의 세트. [번호, RIR, 나머지] */
const session = (...sets: [string, number | null, object?][]) =>
  ({
    exercises: [{
      exerciseId: 5, exerciseName: '벤치프레스', measureType: 'WEIGHT_REPS', round: 1,
      sets: sets.map(([clientSetId, manualRir, patch], i) => ({
        id: 100 + i, clientSetId, weightKg: 80, reps: 10, durationSec: null, isWarmup: false, targetReps: null, bodyWeightKg: null,
        manualRir, toFailure: false, effectiveRir: manualRir, recordedAt: '2026-12-31T19:00:00+09:00', ...patch,
      })),
    }],
  }) as unknown as WorkoutSession
const board = (it: WorkoutSession) => ({ cards: savedCards(it), parked: [] })

describe('저장하지 못한 RIR 남기기', () => {
  test('세트 번호로 남기고 지운다. 0과 지우려던 것(null)을 가른다', () => {
    keepRir(7, 'a', 0)
    keepRir(7, 'b', null)
    keepRir(7, 'c', 4)
    assert.deepEqual([...keptRirs(7)], [['a', 0], ['b', null], ['c', 4]])
    dropRirs(7, ['a', 'c', 'x'])
    assert.deepEqual([...keptRirs(7)], [['b', null]])
    dropRirs(7, ['b'])
    assert.equal(storage.length, 0)
  })

  test('사용자마다 다르다', () => {
    keepRir(7, 'a', 2)
    keepRir(8, 'a', 3)
    dropRirs(8, ['a'])
    assert.deepEqual([[...keptRirs(7)], [...keptRirs(8)]], [[['a', 2]], []])
  })

  test('적은 다음 날까지 둔다. 그다음 날에는 없고, 다시 쓸 때 다른 사용자의 지난 것까지 지운다', () => {
    keepRir(7, 'a', 2)
    keepRir(8, 'z', 2)
    setNow('2027-01-01T23:59:00+09:00')
    assert.equal(keptRirs(7).get('a'), 2)
    setNow('2027-01-02T00:01:00+09:00')
    assert.equal(keptRirs(7).size, 0)
    keepRir(7, 'b', 1)
    assert.deepEqual([...storage.items.keys()], ['session-rir:7'])
    assert.deepEqual([...keptRirs(7)], [['b', 1]])
  })

  test('깨진 것은 없는 것이다. 읽는 것만으로 고쳐 쓰지 않고, 임시 저장은 건드리지 않는다', () => {
    storage.items.set('session-draft:7:2026-12-31', 'x')
    for (const raw of ['{', 'null', '[]', '3', JSON.stringify({ a: { value: 9, savedOn: '2026-12-31' }, b: { value: '2', savedOn: '2026-12-31' }, c: { value: 1 }, d: null })]) {
      storage.items.set('session-rir:7', raw)
      assert.equal(keptRirs(7).size, 0, raw)
      assert.equal(storage.items.get('session-rir:7'), raw)
    }
    keepRir(7, 'a', 1)
    assert.equal(storage.items.get('session-draft:7:2026-12-31'), 'x')
  })

  test('저장 공간이 막혀도 던지지 않는다', () => {
    storage.blocked = true
    keepRir(7, 'a', 1)
    assert.equal(keptRirs(7).size, 0)
  })
})

describe('기록을 열 때', () => {
  const marks = (it: WorkoutSession, kept: [string, number | null][]) => {
    const { board: opened, saved } = withUnsaved(board(it), it, new Map(kept))
    return { rows: opened.cards[0].rows.map((row) => [row.manualRir, row.unsavedRir ?? null]), saved }
  }

  test('서버 값은 그대로 두고 저장하지 못한 것으로 얹는다', () => {
    assert.deepEqual(marks(session(['a', 2], ['b', null]), [['a', 1]]), { rows: [[2, { value: 1, isUnknown: false }], [null, null]], saved: [] })
    assert.deepEqual(marks(session(['a', 2]), [['a', null]]).rows, [[2, { value: null, isUnknown: false }]])
  })

  test('서버에 그 값이 있으면 저장된 것이다 — 0과 지운 것도. 이전 서버의 답은 저장됐다는 뜻이 아니다', () => {
    assert.deepEqual(marks(session(['a', 1], ['b', 0], ['c', null]), [['a', 1], ['b', 0], ['c', null]]), {
      rows: [[1, null], [0, null], [null, null]],
      saved: ['a', 'b', 'c'],
    })
    const none = { manualRir: undefined, toFailure: undefined, effectiveRir: undefined }
    assert.deepEqual(marks(session(['b', null, none]), [['b', 0]]), { rows: [[null, { value: 0, isUnknown: false }]], saved: [] })
  })

  test('이전 서버에서 지우려던 것은 지울 것이 없어 얹지 않지만, 저장된 것으로 보지도 않는다', () => {
    const none = { manualRir: undefined, toFailure: undefined, effectiveRir: undefined }
    assert.deepEqual(marks(session(['c', null, none]), [['c', null]]), { rows: [[null, null]], saved: [] })
  })

  test('서버의 RIR을 읽을 수 없으면 지우려던 것도 저장됐는지 모르는 것이다', () => {
    const broken = { manualRir: null, toFailure: undefined, effectiveRir: null }
    assert.deepEqual(marks(session(['c', null, broken]), [['c', null]]), { rows: [[null, { value: null, isUnknown: true }]], saved: [] })
  })

  test('다른 세트에는 붙지 않는다. 체크하지 않은 줄에도', () => {
    const it = session(['a', 2])
    const plan: SetRow = { ...emptyRow(), clientSetId: 'p' }
    const cards = [{ ...savedCards(it)[0], rows: [...savedCards(it)[0].rows, plan] }]
    const { board: opened } = withUnsaved({ cards, parked: [] }, it, new Map([['x', 1], ['p', 3]]))
    assert.deepEqual(opened.cards[0].rows.map((row) => row.unsavedRir), [undefined, undefined])
  })
})

describe('완료 체크의 답을 잃고 고친 RIR', () => {
  const draft = (rows: Partial<SetRow>[], patch: Partial<ExerciseCard> = {}) =>
    ({ cards: [{ exerciseId: 5, round: 1, name: '', measureType: 'WEIGHT_REPS', routineTarget: null, rows: rows.map((row) => ({ ...emptyRow(), ...row })), ...patch }] }) as unknown as Draft

  test('줄은 서버의 것으로 바뀌지만 적은 값은 남긴다', () => {
    assert.deepEqual([...leftRirs(session(['a', 2]), draft([{ clientSetId: 'a', manualRir: 1 }]))], [['a', 1]])
    assert.deepEqual([...leftRirs(session(['a', null]), draft([{ clientSetId: 'a', manualRir: 0 }]))], [['a', 0]])
  })

  test('같거나, 적지 않았거나, 서버에 없거나, GTG면 남길 것이 없다', () => {
    assert.equal(leftRirs(session(['a', 2]), draft([{ clientSetId: 'a', manualRir: 2 }])).size, 0)
    assert.equal(leftRirs(session(['a', 2]), draft([{ clientSetId: 'a', manualRir: null }])).size, 0)
    assert.equal(leftRirs(session(['a', 2]), draft([{ clientSetId: 'b', manualRir: 1 }])).size, 0)
    assert.equal(leftRirs(session(['a', 2]), draft([{ clientSetId: 'a', manualRir: 1 }], { round: 0 })).size, 0)
    assert.equal(leftRirs(session(['a', 2]), null).size, 0)
  })
})

test('이전 서버라는 안내는 사용자마다 한 번이다. 다시 저장되기 시작하면 다음에 또 알린다', () => {
  rirSupported()
  assert.deepEqual([isFirstUnsupported(7), isFirstUnsupported(7), isFirstUnsupported(8), isFirstUnsupported(8)], [true, false, true, false])
  rirSupported()
  assert.equal(isFirstUnsupported(8), true)
})
