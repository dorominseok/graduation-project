import assert from 'node:assert/strict'
import { beforeEach, describe, mock, test } from 'node:test'
import { bodyWeightField, isInProgress, newSetBodyWeight } from './bodyWeight.ts'
import { planSourceOf, readDraft, saveDraft } from './sessionDraft.ts'
import type { Draft, DraftKind } from './sessionDraft.ts'
import type { Routine, WorkoutSession } from '../../api/types'
import { buildCards, emptyRow, MAX_ROUND } from './sessionPlan.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'

const USER = 7
const SUN = '2026-12-27'
const MON = '2026-12-28'

/** 브라우저의 localStorage. {@code blocked}면 저장이 막힌다 */
class FakeStorage {
  items = new Map<string, string>()
  blocked = false
  get length() {
    return this.items.size
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    if (this.blocked) throw new Error('QuotaExceededError')
    this.items.set(key, value)
  }
  removeItem(key: string) {
    this.items.delete(key)
  }
}
let storage = new FakeStorage()

/** 한국 시각 */
const at = (day: string, time: string) => new Date(`${day}T${time}+09:00`)
const setNow = (day: string, time: string) => mock.timers.setTime(at(day, time).getTime())

let ids = 0
const uuid = (version: 4 | 5 = 4) => `${String(++ids).padStart(8, '0')}-0000-${version}000-8000-000000000000`
/** 체크한 세트. 저장된 시각까지 있어야 한다 */
const done = (day: string, time: string, clientSetId = uuid()): SetRow => row({ clientSetId, savedId: 1, recordedAt: at(day, time).toISOString() })
const row = (patch: Partial<SetRow> = {}): SetRow => ({ ...emptyRow(), clientSetId: uuid(), weightKg: 60, reps: 10, ...patch })
const card = (exerciseId: number, rows: SetRow[], patch: Partial<ExerciseCard> = {}): ExerciseCard => ({
  exerciseId,
  round: 1,
  name: `종목${exerciseId}`,
  measureType: 'WEIGHT_REPS',
  routineTarget: null,
  rows,
  ...patch,
})
const save = (cards: ExerciseCard[], kind: DraftKind = 'plan', performedOn = SUN, routineKey: string | null = '5/1:1:4', userId = USER) =>
  saveDraft({ userId, performedOn, kind, routineKey }, cards)
const plan = (performedOn = SUN) => readDraft(USER, performedOn, 'plan').draft
const record = (performedOn = SUN) => readDraft(USER, performedOn, 'record').draft
const keys = () => [...storage.items.keys()].sort()

/** 일요일 기록. 세트는 [번호, 저장된 날, 시각, 회차] */
const session = (...sets: [string, string, string, number?][]) => ({
  performedOn: SUN,
  exercises: sets.map(([clientSetId, day, time, round = 1]) => ({
    round,
    sets: [{ clientSetId, recordedAt: at(day, time).toISOString() }],
  })),
})

beforeEach(() => {
  storage = new FakeStorage()
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  mock.timers.reset()
  mock.timers.enable({ apis: ['Date'], now: at(SUN, '23:50:00') })
})

describe('임시 저장의 자리', () => {
  test('체크하지 않은 행의 값과 카드 순서를 그대로 남긴다', () => {
    const typed = row({ weightKg: 80, reps: 7, targetReps: 8, restSec: 150, bodyWeightKg: 72.5 })
    const warmup = row({ isWarmup: true, weightKg: 20 })
    const time = card(3, [row({ weightKg: null, reps: null, durationSec: 45 })], { measureType: 'TIME', round: 2 })
    save([card(2, [typed, warmup]), card(1, []), time])
    assert.deepEqual(plan()?.cards, [card(2, [typed, warmup]), card(1, []), time])
  })

  test('체크한 세트는 번호와 저장된 시각만 남긴다 — 값은 서버의 것이다', () => {
    const set = done(SUN, '23:40:00')
    save([card(1, [set, row()])])
    assert.deepEqual(plan()?.checked, { [set.clientSetId]: at(SUN, '23:40:00').getTime() })
    assert.equal(plan()?.cards[0].rows.length, 1)
  })

  test('지난 기록 화면에 적은 것은 계획을 덮지 않는다', () => {
    const planned = [card(1, [row({ weightKg: 80 })]), card(9, [row()])]
    save(planned)
    setNow(MON, '08:00:00')
    save([card(1, []), card(4, [row({ reps: 3 })])], 'record', SUN, null)
    assert.deepEqual(plan()?.cards, planned)
    assert.equal(record()?.cards[1].rows[0].reps, 3)
  })

  test('다른 날 · 다른 사용자의 것과 섞이지 않는다', () => {
    save([card(1, [row({ weightKg: 80 })])])
    save([card(2, [row()])], 'plan', '2026-12-20')
    save([card(3, [row()])], 'plan', SUN, null, 8)
    assert.deepEqual([plan()?.cards[0].exerciseId, plan('2026-12-20')?.cards[0].exerciseId], [1, 2])
    assert.equal(readDraft(8, SUN, 'plan').draft?.cards[0].exerciseId, 3)
    assert.equal(readDraft(9, SUN, 'plan').draft, null)
  })
})

describe('보존 기간', () => {
  test('저장한 다음 날까지 둔다. 새 날의 운동을 저장해도 남는다', () => {
    save([card(1, [row({ weightKg: 80 })])])
    setNow(MON, '00:05:00')
    save([card(2, [row()])], 'plan', MON)
    assert.equal(plan()?.cards[0].rows[0].weightKg, 80)
    setNow(MON, '23:59:59')
    save([card(2, [row()])], 'plan', MON)
    assert.equal(plan()?.cards[0].rows[0].weightKg, 80)
  })

  test('그다음 날이 되면 지운다 — 지난 기록 것도, 다른 사용자 것도', () => {
    save([card(1, [row()])])
    save([card(1, [row()])], 'record', '2026-12-01')
    save([card(1, [row()])], 'plan', SUN, null, 8)
    setNow('2026-12-29', '00:00:00')
    save([card(2, [row()])], 'plan', '2026-12-29')
    assert.deepEqual(keys(), [`session-draft:${USER}:2026-12-29`])
  })

  test('달 · 해가 바뀌어도 하루다', () => {
    setNow('2026-12-31', '23:50:00')
    save([card(1, [row()])], 'plan', '2026-12-31')
    setNow('2027-01-01', '12:00:00')
    save([card(2, [row()])], 'plan', '2027-01-01')
    assert.ok(plan('2026-12-31'))
    setNow('2027-01-02', '00:01:00')
    save([card(2, [row()])], 'plan', '2027-01-02')
    assert.equal(plan('2026-12-31'), null)
  })

  /** 저장한 날과 여는 날. 계획은 저장한 날의 기록이고, 지난 기록은 12월 20일의 것이다 */
  const CASES: [string, string, boolean][] = [
    [SUN, SUN, true],
    [SUN, MON, true],
    [SUN, '2026-12-29', false],
    [SUN, '2027-01-10', false],
    ['2026-12-31', '2027-01-01', true],
    ['2026-12-31', '2027-01-02', false],
  ]
  for (const [savedOn, openedOn, isLeft] of CASES) {
    test(`${savedOn}에 저장하고 ${openedOn}에 열면 ${isLeft ? '있다' : '없다'} — 그 사이 다른 것을 저장했든 아니든`, () => {
      for (const kind of ['plan', 'record'] as const) {
        for (const other of [false, true]) {
          storage.items.clear()
          const day = kind === 'plan' ? savedOn : '2026-12-20'
          setNow(savedOn, '23:59:59')
          save([card(1, [row({ weightKg: 80 })])], kind, day)
          setNow(openedOn, '00:00:00')
          if (other) save([card(2, [row()])], 'plan', '2026-12-01')
          const read = readDraft(USER, day, kind)
          assert.equal(read.draft?.cards[0].rows[0].weightKg, isLeft ? 80 : undefined, `${kind} ${other}`)
          assert.equal(read.damaged, false)
        }
      }
    })
  }

  test('읽는 것만으로 지우거나 다른 자리를 훑지 않는다', () => {
    save([card(1, [row()])], 'record', '2026-12-20')
    save([card(1, [row()])], 'plan', SUN, null, 8)
    const before = new Map(storage.items)
    setNow('2027-01-10', '09:00:00')
    storage.key = () => assert.fail('다른 자리를 훑는다')
    assert.equal(record('2026-12-20'), null)
    assert.deepEqual(storage.items, before)
  })

  test('자정을 넘겨 이어서 하는 동안은 만료되지 않는다', () => {
    const set = done(SUN, '23:58:00')
    save([card(1, [set, row({ weightKg: 80 })])])
    for (const time of ['00:00:00', '00:27:59']) {
      setNow(MON, time)
      assert.equal(planSourceOf(session([set.clientSetId, SUN, '23:58:00']), plan(), at(MON, time)), 'routine')
      assert.equal(plan()?.cards[0].rows[0].weightKg, 80)
    }
  })

  test('기기가 어느 시간대에 있든 한국 날짜로 센다', () => {
    // 로스앤젤레스는 한국보다 17시간 늦다. 기기 날짜로는 28일이지만 한국은 29일이다
    save([card(1, [row()])])
    mock.timers.setTime(Date.parse('2026-12-28T23:59:59+09:00'))
    assert.ok(plan())
    mock.timers.setTime(Date.parse('2026-12-28T07:00:00-08:00'))
    assert.equal(plan(), null)
  })

  test('읽을 수 없는 것은 기록의 날짜로 센다. 다른 임시 저장을 지우거나 막지 않는다', () => {
    storage.items.set(`session-draft:${USER}:${SUN}`, '{"savedOn":"2026-12-27","cards":[{"exer')
    storage.items.set(`session-draft:${USER}:2026-12-20`, '깨짐')
    storage.items.set('theme', 'glass')
    setNow(MON, '00:05:00')
    assert.equal(save([card(2, [row()])], 'plan', MON), true)
    assert.deepEqual(keys(), [`session-draft:${USER}:${SUN}`, `session-draft:${USER}:${MON}`, 'theme'])
  })
})

describe('저장하지 못할 때와 깨진 것', () => {
  test('저장 공간이 없으면 false — 전에 남긴 것은 그대로다', () => {
    save([card(1, [row({ weightKg: 80 })])])
    storage.blocked = true
    assert.equal(save([card(1, [])]), false)
    assert.equal(plan()?.cards[0].rows[0].weightKg, 80)
  })

  test('브라우저가 저장소를 막아도 던지지 않는다', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      get: () => {
        throw new Error('SecurityError')
      },
      configurable: true,
    })
    assert.deepEqual(readDraft(USER, SUN, 'plan'), { draft: null, damaged: true, cardLost: true })
    assert.equal(save([card(1, [row()])]), false)
  })

  test('없는 것과 못 읽은 것을 가른다', () => {
    assert.deepEqual(readDraft(USER, SUN, 'plan'), { draft: null, damaged: false, cardLost: false })
    for (const raw of ['{"savedOn"', 'null', '3', '[]', '{}', '{"cards":{}}']) {
      storage.items.set(`session-draft:${USER}:${SUN}`, raw)
      assert.deepEqual(readDraft(USER, SUN, 'plan'), { draft: null, damaged: true, cardLost: true }, raw)
    }
  })

  test('일부만 깨졌으면 나머지를 살리고, 못 읽은 것이 있다고 알린다', () => {
    const good = card(1, [row({ weightKg: 80 })])
    const cards = [null, { ...good, exerciseId: '1' }, { ...good, measureType: '?' }, { ...good, rows: null }, good]
    storage.items.set(`session-draft:${USER}:${SUN}`, JSON.stringify({ savedOn: SUN, routineKey: '5/', cards }))
    const { draft, damaged, cardLost } = readDraft(USER, SUN, 'plan')
    assert.deepEqual(draft?.cards, [good])
    assert.deepEqual([damaged, cardLost], [true, true])
  })

  /** 저장된 글자를 그대로 둔다 */
  const put = (cards: unknown[], patch: object = {}) =>
    storage.items.set(`session-draft:${USER}:${SUN}`, JSON.stringify({ savedOn: SUN, routineKey: '5/1:1:4', cards, ...patch }))

  test('회차가 없으면 회차 전에 남긴 것이라 1회차, 0은 GTG, 상한까지는 그 회차다', () => {
    put([{ ...card(1, [row()]), round: undefined }, card(2, [row()], { round: 0 }), card(3, [row()], { round: MAX_ROUND })])
    const { draft, damaged } = readDraft(USER, SUN, 'plan')
    assert.deepEqual(draft?.cards.map((it) => it.round), [1, 0, MAX_ROUND])
    assert.equal(damaged, false)
  })

  test('틀린 회차를 1회차로 바꾸지 않는다 — 같은 종목의 1회차에 섞이면 거기에 저장된다', () => {
    const good = card(1, [row({ weightKg: 80 })])
    for (const round of [MAX_ROUND + 1, 99, -1, 1.5, '2', null, true, {}]) {
      put([good, { ...card(1, [row({ weightKg: 200, reps: 1 })]), round }, card(2, [row()], { round: 2 })])
      const { draft, damaged, cardLost } = readDraft(USER, SUN, 'plan')
      assert.deepEqual(draft?.cards.map((it) => [it.exerciseId, it.round, it.rows.length]), [[1, 1, 1], [2, 2, 1]], String(round))
      assert.equal(draft?.cards[0].rows[0].weightKg, 80)
      assert.deepEqual([damaged, cardLost], [true, true], String(round))
    }
  })

  test('버린 줄이나 칸이 있으면 못 읽은 것이 있다고 알린다 — 아니면 여는 순간 원본이 덮인다', () => {
    const good = row({ weightKg: 80 })
    const rows: unknown[] = [null, 3, [], { ...good, weightKg: '80' }, { ...good, reps: {} }, { ...good, isWarmup: 'yes' }, { ...good, restSec: null }]
    for (const bad of rows) {
      put([card(1, [good, bad as SetRow])])
      const { draft, damaged, cardLost } = readDraft(USER, SUN, 'plan')
      assert.deepEqual(draft?.cards[0].rows[0], good)
      assert.deepEqual([damaged, cardLost], [true, false], JSON.stringify(bad))
    }
    for (const patch of [{ routineKey: 5 }, { checked: [] }, { savedOn: '어제' }]) {
      put([card(1, [good])], patch)
      assert.deepEqual([readDraft(USER, SUN, 'plan').damaged, plan()?.cards.length], [true, 1], JSON.stringify(patch))
    }
    put([{ ...card(1, [good]), routineTarget: 3 }])
    assert.equal(readDraft(USER, SUN, 'plan').damaged, true)
  })

  test('깨진 것이 있어도 서버에 저장된 세트는 모두 그대로 나온다. 깨진 루틴 종목은 뺀 것이 아니라 다시 채운다', async () => {
    const set = (id: number, round: number) => ({ id, clientSetId: uuid(), setNo: 1, weightKg: 60, reps: 8, durationSec: null, isWarmup: false, targetReps: null, bodyWeightKg: null, recordedAt: at(SUN, '23:40:00').toISOString(), round })
    const saved = [set(11, 1), set(12, 2)]
    const record = {
      id: 1,
      performedOn: SUN,
      routineId: 5,
      cardOrder: [],
      exercises: saved.map((it) => ({ exerciseId: 1, exerciseName: '종목1', measureType: 'WEIGHT_REPS', round: it.round, sets: [it] })),
    } as unknown as WorkoutSession
    const item = (id: number) => ({ id, exerciseId: id, exerciseName: `종목${id}`, measureType: 'WEIGHT_REPS', plannedSets: 2, repMin: 8, repMax: 12, removed: false, firstTime: true, position: id })
    const routine = { id: 5, items: [item(1), item(2), item(3)] } as unknown as Routine
    const target = { routineTarget: '2세트 × 8~12회' }
    const parts = [card(1, [row({ weightKg: 80 })], target), { ...card(2, [row({ weightKg: 90 })], target), round: 99 }]
    const build = async (left: ReturnType<typeof readDraft>) =>
      (await buildCards(record, routine, left.draft, async () => null, { restoreRoutine: left.cardLost })).cards

    put(parts, { routineKey: '5/1:1:2,2:2:2,3:3:2' })
    const cards = await build(readDraft(USER, SUN, 'plan'))
    assert.deepEqual(cards.flatMap((it) => it.rows).map((it) => it.savedId).filter((id) => id !== null).sort(), [11, 12])
    assert.deepEqual(cards.map((it) => [it.exerciseId, it.round, it.rows.length]), [[1, 1, 2], [2, 1, 2], [3, 1, 2], [1, 2, 1]])
    assert.ok(cards.every((it) => it.rows.every((line) => line.weightKg !== 90)))

    // 깨진 것이 없으면 여기 없는 루틴 종목은 사용자가 뺀 것이다
    put([parts[0]], { routineKey: '5/1:1:2,2:2:2,3:3:2' })
    assert.deepEqual((await build(readDraft(USER, SUN, 'plan'))).map((it) => [it.exerciseId, it.round]), [[1, 1], [1, 2]])
  })

  test('칸이 없거나 모양이 틀리면 그 칸만 비운다. 저장된 세트로 보이게 하지 않는다', () => {
    const bad = { clientSetId: 'x', weightKg: '80', reps: 9, savedId: 12, isWarmup: 'yes' }
    storage.items.set(
      `session-draft:${USER}:${SUN}`,
      JSON.stringify({ savedOn: SUN, routineKey: null, cards: [{ ...card(1, []), rows: [bad, null] }] }),
    )
    const read = plan()?.cards[0]
    assert.equal(read?.rows.length, 1)
    assert.match(read!.rows[0].clientSetId, /^[\da-f-]{36}$/)
    assert.deepEqual({ ...read!.rows[0], clientSetId: '' }, { ...emptyRow(), clientSetId: '', reps: 9, edited: true })
  })

  test('RIR도 남긴다. 0과 적지 않은 것, 직접 적은 0과 실패로 표시한 것을 가른다', () => {
    const rows = [
      row({ manualRir: 0 }), row({ manualRir: null }), row({ manualRir: 4 }),
      row({ manualRir: 3, targetReps: 12, toFailure: true }), row({ targetReps: 12 }), row({ manualRir: 2, isWarmup: true }),
    ]
    assert.equal(save([card(1, rows), card(1, [row({ manualRir: 1 })], { round: 2 })]), true)
    assert.deepEqual(plan()?.cards[0].rows, rows)
    assert.equal(plan()?.cards[1].rows[0].manualRir, 1)
    assert.equal(readDraft(USER, SUN, 'plan').damaged, false)
  })

  test('RIR 칸이 생기기 전에 남긴 것은 적지 않은 것이다. 깨진 것이 아니고, 실패 세트에 0을 적용하지 않는다', () => {
    const before = row({ reps: 8, targetReps: 10 })
    // undefined인 칸은 저장되지 않는다 — 칸이 없던 때와 같다
    put([{ ...card(1, []), rows: [{ ...before, manualRir: undefined, toFailure: undefined }] }])
    const { draft, damaged } = readDraft(USER, SUN, 'plan')
    assert.deepEqual(draft?.cards[0].rows[0], { ...before, manualRir: null, toFailure: false })
    assert.equal(damaged, false)
  })

  test('RIR이 틀렸으면 그 칸만 비우고 깨졌다고 알린다. 비슷한 숫자로 바꾸거나 0을 만들지 않는다', () => {
    for (const bad of [{ manualRir: 5 }, { manualRir: -1 }, { manualRir: 1.5 }, { manualRir: '2' }, { manualRir: true }, { toFailure: 'true' }, { toFailure: 1 }]) {
      put([{ ...card(1, []), rows: [{ ...row({ weightKg: 80, reps: 8, targetReps: 10 }), ...bad }] }])
      const { draft, damaged, cardLost } = readDraft(USER, SUN, 'plan')
      const { weightKg, targetReps, manualRir, toFailure } = draft!.cards[0].rows[0]
      assert.deepEqual([weightKg, targetReps, manualRir, toFailure, damaged, cardLost], [80, 10, null, false, true, false], JSON.stringify(bad))
    }
  })

  test('같은 카드가 둘이면 하나로 모은다', () => {
    const [a, b] = [row({ reps: 1 }), row({ reps: 2 })]
    storage.items.set(`session-draft:${USER}:${SUN}`, JSON.stringify({ savedOn: SUN, routineKey: null, cards: [card(1, [a]), card(1, [b])] }))
    assert.deepEqual(plan()?.cards, [card(1, [a, b])])
  })
})

describe('루틴에서 빠져 보관한 카드(D-42)', () => {
  const slot = { userId: USER, performedOn: SUN, kind: 'plan', routineKey: '5/1:1:4' } as const
  const away = { ...card(2, [row({ weightKg: 100, edited: true }), row()], { routineTarget: '4세트 × 8~12회' }), planned: 4 }
  const stored = () => JSON.parse(storage.items.get(`session-draft:${USER}:${SUN}`)!)
  const put = (patch: object) => storage.items.set(`session-draft:${USER}:${SUN}`, JSON.stringify({ savedOn: SUN, routineKey: '5/1:1:4', cards: [card(1, [row()])], ...patch }))

  test('화면의 카드와 함께 남기고 같은 날 · 사용자 · 기한으로 읽는다', () => {
    saveDraft(slot, [card(1, [row()])], [away])
    assert.deepEqual(plan()?.parked, [away])
    assert.equal(readDraft(USER, MON, 'plan').draft, null)
    assert.equal(readDraft(USER + 1, SUN, 'plan').draft, null)
    setNow(MON, '23:59:00')
    assert.deepEqual(plan()?.parked, [away])
    setNow('2026-12-29', '00:00:00')
    assert.equal(plan(), null)
  })

  test('보관한 것이 없으면 칸을 만들지 않는다. 전에 남긴 것에 없어도 깨진 것이 아니다', () => {
    save([card(1, [row()])])
    assert.equal('parked' in stored(), false)
    const read = readDraft(USER, SUN, 'plan')
    assert.deepEqual([read.damaged, read.draft?.parked], [false, undefined])
  })

  test('깨졌으면 원래 글자를 덮지 않게 알린다. 화면의 종목이 없어진 것으로 보지는 않는다', () => {
    for (const parked of [3, {}, [null], [{ ...away, round: 99 }], [{ ...away, planned: '4' }], [{ ...away, rows: [{ ...away.rows[0], reps: 'x' }] }]]) {
      put({ parked })
      const { draft, damaged, cardLost } = readDraft(USER, SUN, 'plan')
      assert.deepEqual([damaged, cardLost, draft?.cards.length], [true, false, 1], JSON.stringify(parked))
    }
    put({ parked: [null, away] })
    assert.deepEqual(plan()?.parked, [away])
  })

  test('직접 적은 줄인지 모르는 예전 줄은 적은 것으로 읽는다', () => {
    put({ cards: [card(1, [{ ...row({ weightKg: 80 }), edited: undefined as unknown as boolean }, row()])] })
    assert.deepEqual(plan()?.cards[0].rows.map((it) => it.edited), [true, false])
    assert.equal(readDraft(USER, SUN, 'plan').damaged, false)
  })
})

describe('D-40 전에 남긴 임시 저장', () => {
  /** 예전 화면이 남긴 모양 — 계획과 지난 기록이 한 자리에 있고, 체크한 번호가 없다 */
  const old = (savedOn: string, routineKey: string | null) =>
    storage.items.set(
      `session-draft:${USER}:${SUN}`,
      JSON.stringify({
        savedOn,
        routineKey,
        cards: [{ exerciseId: 1, name: '종목1', measureType: 'WEIGHT_REPS', routineTarget: null, rows: [{ clientSetId: uuid(), weightKg: 80, reps: 8, durationSec: null, isWarmup: false, restSec: 90, savedId: null }] }],
      }),
    )

  test('그날 남긴 것은 계획으로 읽는다. 회차 · 목표 · 체중 칸이 없어도', () => {
    old(SUN, '5/1:1:4')
    const [read] = plan()?.cards ?? []
    assert.deepEqual([read.round, read.rows[0].weightKg, read.rows[0].targetReps, read.rows[0].wasSaved, read.rows[0].bodyWeightKg], [1, 80, null, false, null])
    assert.equal(record(), null)
  })

  test('다른 날 남긴 것은 지난 기록에 적던 것이다', () => {
    old(MON, null)
    assert.equal(record()?.cards[0].rows[0].weightKg, 80)
  })

  test('이어서 하는 운동의 근거로 쓰지 않는다', () => {
    old(MON, null)
    const read = plan()!
    assert.equal(planSourceOf(session([read.cards[0].rows[0].clientSetId, MON, '00:05:00']), read, at(MON, '00:10:00')), null)
  })
})

describe('어제 기록에 계획을 펼칠지', () => {
  /** 23:50까지 계획 화면을 열어 둔 사람의 임시 저장 */
  const planned = (rows: SetRow[], kind: DraftKind = 'plan'): Draft => {
    save([card(1, rows)], kind)
    return readDraft(USER, SUN, kind).draft!
  }
  const id = uuid()

  test('오늘 기록은 늘 펼친다', () => {
    assert.equal(planSourceOf(session(), null, at(SUN, '09:00:00')), 'routine')
  })

  test('기기 시계가 서버보다 늦어 기록이 기기의 내일이어도 오늘 기록이다', () => {
    assert.equal(planSourceOf(session(), null, at('2026-12-26', '23:59:30')), 'routine')
  })

  test('자정을 넘겨 이어서 하면 펼친다 — 30분 직전 · 정확히 · 직후', () => {
    const day = session([id, SUN, '23:50:00.000'])
    assert.equal(planSourceOf(day, null, at(MON, '00:19:59.999')), 'routine')
    assert.equal(planSourceOf(day, null, at(MON, '00:20:00.000')), 'routine')
    assert.equal(planSourceOf(day, null, at(MON, '00:20:00.001')), null)
  })

  test('세트 없이 자정을 넘겼으면 펼치지 않는다', () => {
    assert.equal(planSourceOf(session(), planned([row()]), at(MON, '00:05:00')), null)
  })

  test('자정 뒤의 첫 세트 — 펼쳐 둔 화면의 줄로 저장했으면 이어서 하는 운동이다', () => {
    const first = done(MON, '00:05:00.000')
    // 저장 응답을 받았으면 체크된 줄로, 못 받고 나갔으면 체크하지 않은 줄로 남아 있다
    for (const left of [planned([first, row()]), planned([row({ clientSetId: first.clientSetId }), row()])]) {
      const day = session([first.clientSetId, MON, '00:05:00.000'])
      assert.equal(isInProgress(day, at(MON, '00:10:00')), false)
      assert.equal(planSourceOf(day, left, at(MON, '00:10:00')), 'routine')
      assert.equal(planSourceOf(day, left, at(MON, '00:35:00.000')), 'routine')
      assert.equal(planSourceOf(day, left, at(MON, '00:35:00.001')), null)
    }
  })

  test('켜 둔 화면에서 오래 쉬고 이어 한 운동도, 그 뒤로 이어지는 세트까지', () => {
    const [before, resumed] = [done(SUN, '23:40:00'), done(MON, '00:30:00')]
    const left = planned([before, resumed])
    const sets: [string, string, string][] = [[before.clientSetId, SUN, '23:40:00'], [resumed.clientSetId, MON, '00:30:00']]
    assert.equal(planSourceOf(session(...sets), left, at(MON, '00:40:00')), 'routine')
    // 다른 기기에서 이어서 한 세트가 뒤에 있어도 30분 안 간격이면 그 운동이다
    assert.equal(planSourceOf(session(...sets, [uuid(), MON, '00:55:00']), left, at(MON, '01:20:00')), 'routine')
  })

  test('지난 기록을 열어 빠뜨린 세트를 적은 것은 이어서 하는 운동이 아니다', () => {
    const set = done(SUN, '20:00:00')
    const left = planned([set, row()])
    setNow(MON, '05:00:00')
    const late = done(MON, '05:01:00')
    save([card(1, [set, late])], 'record', SUN, null)
    const day = session([set.clientSetId, SUN, '20:00:00'], [late.clientSetId, MON, '05:01:00'])
    assert.equal(planSourceOf(day, plan(), at(MON, '05:02:00')), null)
    assert.deepEqual(plan(), left)
  })

  test('지난 기록에서 체크를 풀었다 다시 해도 아니다 — 번호는 같고 저장된 시각만 지금이 된다', () => {
    const set = done(SUN, '20:00:00')
    planned([set, row()])
    assert.equal(planSourceOf(session([set.clientSetId, MON, '05:01:00']), plan(), at(MON, '05:02:00')), null)
  })

  test('임시 저장을 방금 했다는 것은 근거가 아니다', () => {
    setNow(MON, '05:00:00')
    const left = planned([row()])
    assert.equal(left.savedOn, MON)
    assert.equal(planSourceOf(session([uuid(), MON, '05:01:00']), left, at(MON, '05:02:00')), null)
  })

  test('이틀 전 기록은 펼치지 않는다', () => {
    const late = done('2026-12-29', '00:05:00')
    assert.equal(planSourceOf(session([late.clientSetId, '2026-12-29', '00:05:00']), planned([late]), at('2026-12-29', '00:06:00')), null)
  })

  test('가져온 세트는 근거가 아니다. 직접 기록과 섞여 있으면 직접 기록만 본다', () => {
    const imported = done(MON, '00:01:00', uuid(5))
    const own = done(SUN, '20:00:00')
    const left = planned([imported, own])
    assert.equal(planSourceOf(session([imported.clientSetId, SUN, '23:59:00']), left, at(MON, '00:05:00')), null)
    assert.equal(planSourceOf(session([imported.clientSetId, MON, '00:01:00']), left, at(MON, '00:05:00')), null)
    assert.equal(planSourceOf(session([imported.clientSetId, SUN, '23:59:00'], [own.clientSetId, SUN, '20:00:00']), left, at(MON, '00:05:00')), null)
    assert.equal(planSourceOf(session([imported.clientSetId, SUN, '20:00:00'], [own.clientSetId, SUN, '23:59:00']), left, at(MON, '00:05:00')), 'routine')
  })

  test('GTG만 이어지면 여기 남은 것만 되살린다. 어제 루틴을 새로 펼치지 않는다', () => {
    const gtg = done(MON, '00:01:00')
    assert.equal(planSourceOf(session([gtg.clientSetId, SUN, '23:50:00', 0]), null, at(MON, '00:05:00')), 'draft')
    assert.equal(planSourceOf(session([gtg.clientSetId, MON, '00:01:00', 0]), planned([gtg]), at(MON, '00:05:00')), 'draft')
    assert.equal(planSourceOf(session([uuid(), SUN, '23:45:00', 2], [gtg.clientSetId, SUN, '23:50:00', 0]), null, at(MON, '00:05:00')), 'routine')
  })
})

describe('계획을 되살려도 체중 규칙은 그대로다(D-33)', () => {
  test('자정 뒤의 첫 세트로 펼친 어제 기록에는 지금 체중을 채우지 않는다', () => {
    const first = done(MON, '00:05:00')
    save([card(1, [first, row()])])
    const day = session([first.clientSetId, MON, '00:05:00'])
    const now = at(MON, '00:10:00')
    assert.equal(planSourceOf(day, plan(), now), 'routine')
    const pullUp = card(2, [row({ weightKg: null })], { measureType: 'BODYWEIGHT_REPS' })
    assert.equal(bodyWeightField(pullUp, newSetBodyWeight(pullUp, [pullUp], isInProgress(day, now), 80)).value, null)
  })
})
