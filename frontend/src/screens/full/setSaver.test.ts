import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import { ApiError } from '../../api/errors.ts'
import type { CreateSetRequest, UpdateSetRequest, WorkoutSession } from '../../api/types.ts'
import { rirOf } from './rir.ts'
import { savedCards } from './sessionPlan.ts'
import { emptyRow } from './sessionPlan.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'
import { kindChange } from './setKind.ts'
import type { SetKind } from './setKind.ts'
import { SetSaver } from './setSaver.ts'
import type { RirResult, SetView } from './setSaver.ts'
import { changeFor, uncheckedRow } from './setSync.ts'
import type { SetValues } from './setSync.ts'
import { dropRirs, keptRirs, withUnsaved } from './unsavedRir.ts'

/** 브라우저의 localStorage */
class FakeStorage {
  items = new Map<string, string>()
  get length() {
    return this.items.size
  }
  key = (index: number) => [...this.items.keys()][index] ?? null
  getItem = (key: string) => this.items.get(key) ?? null
  setItem = (key: string, value: string) => void this.items.set(key, value)
  removeItem = (key: string) => void this.items.delete(key)
}
beforeEach(() => {
  Object.assign(globalThis, { localStorage: new FakeStorage() })
})

const USER = 7
const SESSION = 1
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

interface Stored {
  id: number
  clientSetId: string
  weightKg: number | null
  reps: number | null
  durationSec: number | null
  isWarmup: boolean
  targetReps: number | null
  bodyWeightKg: number | null
  manualRir: number | null
  toFailure: boolean
  recordedAt: string
}

/**
 * 요청 하나의 결말. ok 저장됨 / lost 저장됐는데 답을 잃음 / dropped 닿지 못함 / 500 / 401 로그인이 풀림 / 그 밖은 저장됐고 본문이 그것임.
 * 늦게 오는 답은 [결말, 밀리초]다
 */
type Outcome = 'ok' | 'lost' | 'dropped' | '500' | '401' | { body: (set: object) => unknown }

/** #106 서버의 규칙을 그대로 옮긴 가짜 서버(`WorkoutService.addSet`·`updateSet`, `Rir.effective`) */
class Server {
  sets: Stored[] = []
  log: string[] = []
  next: (Outcome | [Outcome, number])[] = []
  hasRir = true
  isReadable = true
  /** 다시 읽은 답을 바꾼다 */
  readAs = (set: object): object => set
  private ids = 100
  private clock = Date.parse('2026-12-31T19:00:00+09:00')
  private readonly card: ExerciseCard

  constructor(card: ExerciseCard) {
    this.card = card
  }

  private get accepts() {
    return this.card.measureType !== 'TIME' && this.card.round !== 0
  }

  effective(set: Stored): number | null {
    if (!this.accepts || set.isWarmup) return null
    if (set.targetReps !== null) return set.toFailure ? 0 : null
    return set.manualRir
  }

  private answer(set: Stored) {
    const { manualRir, toFailure, ...base } = set
    return { ...base, ...(this.hasRir ? { manualRir, toFailure, effectiveRir: this.effective(set) } : {}) }
  }

  private async run<T>(name: string, work: () => T): Promise<T> {
    this.log.push(name)
    const step = this.next.shift() ?? 'ok'
    const [outcome, ms] = Array.isArray(step) ? step : [step, 1]
    if (outcome === 'dropped') await later(ms)
    if (outcome === 'dropped') throw new ApiError(0, 'NETWORK_ERROR', '서버에 연결하지 못했어요')
    if (outcome === '500') throw new ApiError(500, 'UNKNOWN', '요청을 처리하지 못했어요')
    if (outcome === '401') throw new ApiError(401, 'AUTHENTICATION_REQUIRED', '로그인이 필요해요')
    const result = work()
    await later(ms)
    if (outcome === 'lost') throw new ApiError(0, 'NETWORK_ERROR', '서버에 연결하지 못했어요')
    return typeof outcome === 'object' ? (outcome.body(result as object) as T) : result
  }

  addSet = (_session: number, raw: CreateSetRequest) => {
    const body = JSON.parse(JSON.stringify(raw)) as CreateSetRequest
    return this.run(`POST ${JSON.stringify({ rir: body.manualRir, fail: body.toFailure })}`, () => {
      const same = this.sets.find((set) => set.clientSetId === body.clientSetId)
      if (same) return this.whole(same)
      if (body.toFailure && body.targetReps == null) throw new ApiError(400, 'VALIDATION_ERROR', '실패 세트가 아니에요')
      const set: Stored = {
        id: ++this.ids,
        clientSetId: body.clientSetId,
        weightKg: body.weightKg ?? null,
        reps: body.reps ?? null,
        durationSec: body.durationSec ?? null,
        isWarmup: body.isWarmup ?? false,
        targetReps: body.targetReps ?? null,
        bodyWeightKg: body.bodyWeightKg ?? null,
        manualRir: this.accepts && this.hasRir ? (body.manualRir ?? null) : null,
        toFailure: this.accepts && this.hasRir && body.toFailure === true,
        recordedAt: new Date((this.clock += 60_000)).toISOString(),
      }
      this.sets.push(set)
      return this.whole(set)
    })
  }

  updateSet = (_session: number, id: number, raw: UpdateSetRequest) => {
    const body = JSON.parse(JSON.stringify(raw)) as UpdateSetRequest
    return this.run(`PATCH ${JSON.stringify(body)}`, () => {
      const set = this.sets.find((it) => it.id === id)
      if (!set) throw new ApiError(404, 'RESOURCE_NOT_FOUND', '세트를 찾을 수 없어요')
      this.change(set, body)
      return this.whole(set)
    })
  }

  /** 다른 기기도 이것으로 고친다 */
  change(set: Stored, body: UpdateSetRequest) {
    const usesManual = () => this.accepts && !set.isWarmup && set.targetReps === null
    const [used, wasFailure] = [usesManual(), set.targetReps !== null]
    for (const key of ['weightKg', 'reps', 'durationSec', 'isWarmup', 'bodyWeightKg'] as const) {
      if (body[key] != null) Object.assign(set, { [key]: body[key] })
    }
    if (body.targetReps != null) set.targetReps = body.targetReps === 0 ? null : body.targetReps
    if (set.isWarmup) set.targetReps = null
    if (!this.hasRir) return
    set.toFailure = (set.toFailure && wasFailure && set.targetReps !== null) || (this.accepts && body.toFailure === true && set.targetReps !== null)
    if (body.manualRir !== undefined && (used || usesManual())) set.manualRir = body.manualRir
  }

  deleteSet = (_session: number, id: number) =>
    this.run('DELETE', () => {
      if (!this.sets.some((it) => it.id === id)) throw new ApiError(404, 'RESOURCE_NOT_FOUND', '세트를 찾을 수 없어요')
      this.sets = this.sets.filter((it) => it.id !== id)
    })

  getSession = async () => {
    this.log.push('GET')
    await later(1)
    if (!this.isReadable) throw new ApiError(0, 'NETWORK_ERROR', '서버에 연결하지 못했어요')
    return this.record
  }

  get record() {
    const { exerciseId, round, measureType, name } = this.card
    const sets = this.sets.map((set) => this.readAs(this.answer(set)))
    return { id: SESSION, performedOn: '2026-12-31', exercises: sets.length ? [{ exerciseId, round, exerciseName: name, measureType, sets }] : [] } as unknown as WorkoutSession
  }

  private whole(set: Stored) {
    return { ...this.answer(set), sessionId: SESSION, exerciseId: this.card.exerciseId, round: this.card.round }
  }
}

/** 기록 화면. 화면이 하는 대로 먼저 바꾸고 {@link SetSaver}에 맡긴다 */
function open(patch: Partial<SetRow> = {}, cardPatch: Partial<ExerciseCard> = {}) {
  const card: ExerciseCard = { exerciseId: 5, round: 1, name: '벤치프레스', measureType: 'WEIGHT_REPS', routineTarget: null, rows: [], ...cardPatch }
  const server = new Server(card)
  const saver = new SetSaver(server)
  const told: RirResult[] = []
  const fails: string[] = []
  const screen = { row: { ...emptyRow(), clientSetId: 'a', weightKg: 80, reps: 10, ...patch } as SetRow, isHere: true, stats: 0 }
  const view: SetView = {
    current: () => (screen.isHere ? screen.row : null),
    update: (_id, change) => {
      if (screen.isHere) screen.row = { ...screen.row, ...change(screen.row) }
    },
    statsChanged: () => void screen.stats++,
    told: (result) => void (result !== null && result !== 'saved' && told.push(result)),
    fail: (err) => void fails.push((err as Error).message),
  }
  const target = () => ({ sessionId: SESSION, card, row: screen.row, userId: USER })
  const edit = (wanted: Partial<SetValues>) => {
    const before = target()
    const change = changeFor(card, wanted)
    screen.row = { ...screen.row, ...change, edited: true, ...('manualRir' in change ? { unsavedRir: undefined } : {}) }
    return saver.edit(before, change, view)
  }
  return {
    server,
    saver,
    told,
    fails,
    screen,
    edit,
    check: () => saver.complete(target(), null, view),
    uncheck: async () => {
      await saver.remove(SESSION, card, screen.row as SetRow & { savedId: number })
      screen.row = { ...screen.row, ...uncheckedRow(screen.row) }
      dropRirs(USER, ['a'])
    },
    rir: (manualRir: number | null) => edit({ manualRir }),
    kind: (kind: SetKind) => edit(kindChange(screen.row, kind)!),
    settled: () => saver.edits.idle(),
    /** 나갔다 다시 연다 */
    reopen: () => {
      const { board, saved } = withUnsaved({ cards: savedCards(server.record), parked: [] }, server.record, keptRirs(USER))
      dropRirs(USER, saved)
      screen.row = board.cards[0].rows[0]
    },
    /** 화면에 적용되는 값과 서버가 적용하는 값이 같은지까지 본다 */
    get shown() {
      const saved = server.sets.find((set) => set.clientSetId === 'a')
      if (saved && server.hasRir && screen.row.savedId !== null) assert.equal(rirOf(card, screen.row), server.effective(saved), '화면과 서버가 적용하는 RIR이 다르다')
      return rirOf(card, screen.row)
    },
    get saved() {
      const { manualRir, toFailure } = server.sets[0]
      return [manualRir, toFailure]
    },
  }
}

const EMPTY = { body: () => ({}) }

describe('완료 체크와 함께', () => {
  test('적은 RIR이 함께 저장된다. 적지 않은 것과 0을 가르고, 요청은 한 번이다', async () => {
    for (const manualRir of [null, 0, 1, 2, 3, 4]) {
      const app = open({ manualRir })
      await app.check()
      assert.deepEqual(app.saved, [manualRir, false])
      assert.equal(app.shown, manualRir)
      assert.equal(app.server.log.length, 1)
      assert.deepEqual([app.told, app.fails], [[], []])
    }
  })

  test('GTG와 시간 종목은 종류를 바꾸고 다시 체크해도 RIR을 보내지 않고, 거절당했다고 알리지 않는다', async () => {
    for (const card of [{ round: 0 }, { measureType: 'TIME' as const }]) {
      const app = open({ durationSec: 60 }, card)
      await app.check()
      for (const kind of ['FAIL', 'MAIN', 'WARMUP', 'MAIN'] as const) {
        await app.kind(kind)
        await app.uncheck()
        await app.check()
      }
      assert.equal(app.server.log.some((it) => /Rir|toFailure|"rir"|"fail"/.test(it)), false, app.server.log.join('\n'))
      assert.deepEqual([app.told, app.fails], [[], []])
    }
  })
})

describe('체크를 풀었다 다시 할 때', () => {
  const recheck = async (patch: Partial<SetRow>, ...kinds: SetKind[]) => {
    const app = open(patch)
    await app.check()
    for (const kind of kinds) await app.kind(kind)
    await app.uncheck()
    await app.check()
    return app
  }

  test('적은 값 · 0 · 4+ · 적지 않음이 그대로다', async () => {
    for (const manualRir of [2, 0, 4, null]) assert.equal((await recheck({ manualRir })).shown, manualRir)
  })

  test('실패로 표시한 세트는 0이 그대로고, 돌아오면 숨은 값이다', async () => {
    const app = await recheck({ manualRir: 3 }, 'FAIL')
    assert.deepEqual([app.shown, ...app.saved], [0, 3, true])
    await app.kind('MAIN')
    assert.equal(app.shown, 3)
  })

  test('워밍업에 숨은 값도 돌아온다', async () => {
    const app = await recheck({ manualRir: 3 }, 'WARMUP')
    assert.deepEqual([app.shown, ...app.saved], [null, 3, false])
    await app.kind('MAIN')
    assert.equal(app.shown, 3)
  })

  test('예전 · 가져온 실패 세트에는 0이 생기지 않는다 — 무게 · 목표를 고쳐도', async () => {
    const app = await recheck({ reps: 8, targetReps: 10 })
    assert.deepEqual([app.shown, ...app.saved], [null, null, false])
    await app.edit({ weightKg: 85 })
    await app.edit({ targetReps: 12 })
    assert.deepEqual([app.shown, ...app.saved], [null, null, false])
  })

  test('지운 값은 돌아오지 않는다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    await app.rir(null)
    await app.uncheck()
    await app.check()
    assert.deepEqual([app.shown, ...app.saved], [null, null, false])
    await app.kind('FAIL')
    await app.kind('MAIN')
    assert.equal(app.shown, null)
  })

  test('저장을 기다리는 중에 풀어도 고친 값이 먼저 닿고, 다시 체크하면 그 값이다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = [['ok', 15]]
    void app.rir(1)
    await app.uncheck()
    await app.check()
    assert.equal(app.shown, 1)
    assert.deepEqual(app.server.log.slice(1), ['PATCH {"manualRir":1}', 'DELETE', 'POST {"rir":1}'])
  })
})

describe('잇달아 고칠 때', () => {
  const start = async (manualRir: number | null = null) => {
    const app = open({ manualRir })
    await app.check()
    return app
  }

  test('1 → 2 → 3, 3 → 지우기, 0 → 지우기 → 0 — 마지막에 고른 값이다', async () => {
    for (const steps of [[1, 2, 3], [3, null], [0, null, 0], [4, 0, null, 1]] as (number | null)[][]) {
      const app = await start()
      // 앞 요청일수록 답이 늦다
      app.server.next = steps.map((_, i) => ['ok', 20 - i * 5])
      for (const step of steps) void app.rir(step)
      assert.equal(app.screen.row.manualRir, steps.at(-1))
      await app.settled()
      assert.equal(app.shown, steps.at(-1))
      assert.deepEqual([keptRirs(USER).size, app.told, app.screen.row.unsavedRir], [0, [], undefined])
    }
  })

  test('늦은 답이 뒤에 고친 것을 덮지 않는다 — RIR · 무게 · 횟수 · 종류를 섞어도', async () => {
    const app = await start(2)
    app.server.next = [['ok', 15], ['ok', 8], ['ok', 1]]
    void app.rir(1)
    void app.edit({ weightKg: 85 })
    void app.edit({ reps: 9 })
    void app.kind('FAIL')
    void app.kind('MAIN')
    await app.settled()
    const { weightKg, reps } = app.server.sets[0]
    assert.deepEqual([app.shown, weightKg, reps, app.screen.row.weightKg, app.screen.row.reps], [1, 85, 8, 85, 8])
  })

  test('RIR만 실패해도 앞뒤에 고친 무게 · 횟수는 그대로다', async () => {
    const app = await start(2)
    app.server.next = ['ok', '500', 'ok']
    void app.edit({ weightKg: 85 })
    void app.rir(1)
    void app.edit({ reps: 9 })
    await app.settled()
    const { weightKg, reps } = app.server.sets[0]
    assert.deepEqual([app.shown, weightKg, reps], [2, 85, 9])
    assert.deepEqual([app.screen.row.weightKg, app.screen.row.reps], [85, 9])
    assert.deepEqual(app.screen.row.unsavedRir, { value: 1, isUnknown: false })
  })

  test('통계는 RIR만 고쳤을 때 다시 읽지 않는다', async () => {
    const app = await start()
    await app.rir(2)
    await app.rir(null)
    assert.equal(app.screen.stats, 0)
    assert.equal(app.server.log.includes('GET'), false)
    await app.edit({ weightKg: 85 })
    assert.equal(app.screen.stats, 1)
  })

  test('저장된 시각과 세트 번호는 그대로다', async () => {
    const app = await start(2)
    const { id, recordedAt } = app.server.sets[0]
    await app.rir(0)
    await app.rir(null)
    assert.deepEqual([app.server.sets[0].id, app.server.sets[0].recordedAt], [id, recordedAt])
    assert.deepEqual([app.screen.row.savedId, app.screen.row.recordedAt], [id, recordedAt])
  })
})

describe('200이 왔지만 답을 믿을 수 없을 때', () => {
  const BROKEN: [string, Outcome][] = [
    ['{}', EMPTY],
    ['null', { body: () => null }],
    ['빈 본문', { body: () => undefined }],
    ['다른 세트', { body: (set) => ({ ...set, clientSetId: 'b' }) }],
    ['RIR 하나가 없음', { body: (set) => ({ ...set, effectiveRir: undefined }) }],
    ['RIR이 글자', { body: (set) => ({ ...set, manualRir: '3' }) }],
    ['RIR이 모순', { body: (set) => ({ ...set, effectiveRir: 0 }) }],
  ]
  for (const [name, outcome] of BROKEN) {
    test(`${name} — 다시 보내지 않고 읽어 보니 저장돼 있다`, async () => {
      const app = open({ manualRir: 2 })
      await app.check()
      app.server.next = [outcome]
      await app.rir(3)
      assert.deepEqual([app.shown, app.screen.row.unsavedRir, app.told, app.fails], [3, undefined, [], []])
      assert.deepEqual(app.server.log.slice(1), ['PATCH {"manualRir":3}', 'GET'])
      assert.equal(keptRirs(USER).size, 0)
    })
  }

  test('다시 읽지도 못하면 저장된 것으로 보이지 않고, 세트는 완료된 채로 둔다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = [EMPTY]
    app.server.isReadable = false
    await app.rir(3)
    assert.deepEqual([app.screen.row.manualRir, app.screen.row.unsavedRir, app.told], [2, { value: 3, isUnknown: true }, ['unknown']])
    assert.equal(app.screen.row.savedId, 101)
    // 다음에 무게를 고친 답이 RIR도 알려 준다
    app.server.isReadable = true
    await app.edit({ weightKg: 85 })
    assert.deepEqual([app.shown, app.screen.row.unsavedRir, keptRirs(USER).size], [3, undefined, 0])
  })

  test('RIR을 고치지 않았는데 RIR만 이상하면 무게는 저장된 것이다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = [{ body: (set) => ({ ...set, effectiveRir: 4 }) }]
    await app.edit({ weightKg: 85 })
    assert.deepEqual([app.screen.row.weightKg, app.shown, app.fails], [85, 2, []])
    assert.equal(app.server.log.length, 2)
  })

  test('완료 체크의 답이 {}여도 저장돼 있으면 완료다. 없으면 완료하지 않고 던진다', async () => {
    const app = open({ manualRir: 0 })
    app.server.next = [EMPTY]
    await app.check()
    assert.deepEqual([app.shown, app.screen.row.savedId, app.server.log], [0, 101, ['POST {"rir":0}', 'GET']])

    const none = open({ manualRir: 0 })
    none.server.next = ['dropped']
    await assert.rejects(none.check())
    assert.deepEqual([none.screen.row.savedId, none.screen.row.manualRir, none.server.sets.length], [null, 0, 0])
  })

  test('완료 체크의 RIR만 이상하면 한 번 더 읽는다. 그래도 모르면 세트만 완료하고 모른다고 한다', async () => {
    const broken = (set: object) => ({ ...set, toFailure: 'no' })
    const app = open({ manualRir: 1 })
    app.server.next = [{ body: broken }]
    await app.check()
    assert.deepEqual([app.shown, app.server.log, app.told], [1, ['POST {"rir":1}', 'GET'], []])

    const still = open({ manualRir: 1 })
    still.server.next = [{ body: broken }]
    still.server.readAs = broken
    await still.check()
    assert.deepEqual([still.screen.row.savedId, still.screen.row.manualRir, still.screen.row.unsavedRir], [101, null, { value: 1, isUnknown: true }])
    assert.deepEqual(still.told, ['unknown'])
  })
})

describe('저장하지 못한 RIR', () => {
  for (const outcome of ['dropped', '500'] as const) {
    test(`2 → 1이 실패하면(${outcome}) 저장된 2를 보이고, 적은 1은 따로 남는다. 저절로 다시 보내지 않는다`, async () => {
      const app = open({ manualRir: 2 })
      await app.check()
      app.server.next = [outcome]
      await app.rir(1)
      assert.deepEqual([app.shown, app.screen.row.unsavedRir, app.told], [2, { value: 1, isUnknown: false }, ['failed']])
      assert.equal(app.screen.row.savedId, 101)
      assert.deepEqual([...keptRirs(USER)], [['a', 1]])
      app.reopen()
      assert.deepEqual([app.shown, app.screen.row.unsavedRir], [2, { value: 1, isUnknown: false }])
      assert.equal(app.server.log.filter((it) => it.startsWith('PATCH')).length, 1)
      // 다시 누르면 저장된다
      await app.rir(1)
      assert.deepEqual([app.shown, app.screen.row.unsavedRir, keptRirs(USER).size], [1, undefined, 0])
    })
  }

  test('지우기가 실패해도 같다. 지워진 것으로 보이지 않는다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = ['500']
    await app.rir(null)
    assert.deepEqual([app.shown, app.screen.row.unsavedRir], [2, { value: null, isUnknown: false }])
    await app.rir(null)
    assert.deepEqual([app.shown, app.screen.row.unsavedRir], [null, undefined])
  })

  test('저장됐는데 답만 잃었으면 저장된 것으로 맞춘다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = ['lost']
    await app.rir(0)
    assert.deepEqual([app.shown, app.screen.row.unsavedRir, app.told, keptRirs(USER).size], [0, undefined, [], 0])
  })

  test('앞의 것이 실패하고 뒤의 것이 저장되면 남길 것이 없다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = ['500', 'ok']
    void app.rir(1)
    void app.rir(3)
    await app.settled()
    assert.deepEqual([app.shown, app.screen.row.unsavedRir, app.told, keptRirs(USER).size], [3, undefined, [], 0])
  })

  test('화면을 떠난 뒤에 실패해도 남는다. 다른 사용자에게는 보이지 않는다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = [['dropped', 10]]
    const sent = app.rir(1)
    app.screen.isHere = false
    await sent
    app.screen.isHere = true
    app.reopen()
    assert.deepEqual(app.screen.row.unsavedRir, { value: 1, isUnknown: false })
    assert.equal(keptRirs(8).size, 0)
  })

  test('로그인이 풀렸으면 서버가 말한 까닭을 알리고, 적은 값은 그 사용자에게 남는다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = ['401']
    await app.rir(1)
    assert.deepEqual([app.fails, app.told, [...keptRirs(USER)]], [['로그인이 필요해요'], [], [['a', 1]]])
  })

  test('체크를 풀면 마지막으로 적은 값이 줄에 남고, 다시 체크하면 함께 저장된다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = ['500']
    void app.rir(1)
    await app.uncheck()
    assert.deepEqual([app.screen.row.manualRir, app.screen.row.unsavedRir, keptRirs(USER).size], [1, undefined, 0])
    await app.check()
    assert.equal(app.shown, 1)
  })
})

describe('다른 기기에서 바뀐 세트', () => {
  test('실패 · 워밍업이 된 세트에는 적용되지 않는다. 화면을 서버에 맞추고 적은 값은 남긴다', async () => {
    for (const change of [{ targetReps: 12, toFailure: true as const }, { isWarmup: true }]) {
      const app = open({ manualRir: 2 })
      await app.check()
      app.server.change(app.server.sets[0], change)
      await app.rir(1)
      assert.equal(app.shown, 'isWarmup' in change ? null : 0)
      assert.deepEqual([app.saved[0], app.screen.row.unsavedRir, app.told], [2, { value: 1, isUnknown: false }, ['replaced']])
    }
  })

  test('다른 기기에서 고친 값을 저절로 덮지 않는다', async () => {
    const app = open({ manualRir: 2 })
    await app.check()
    app.server.next = ['dropped']
    await app.rir(1)
    app.server.change(app.server.sets[0], { manualRir: 4 })
    app.reopen()
    assert.deepEqual([app.shown, app.screen.row.unsavedRir], [4, { value: 1, isUnknown: false }])
    await app.edit({ weightKg: 85 })
    assert.equal(app.saved[0], 4)
  })
})

describe('완료 체크 뒤에 이어 보내는 것', () => {
  test('기다리는 사이 고쳤으면 고친 것만 한 번 보낸다', async () => {
    const app = open({ manualRir: 2 })
    app.server.next = [['ok', 10]]
    const checked = app.check()
    app.screen.row = { ...app.screen.row, manualRir: null }
    await checked
    await app.settled()
    assert.deepEqual(app.server.log, ['POST {"rir":2}', 'PATCH {"manualRir":null}'])
    assert.equal(app.shown, null)
  })

  test('저장됐는지 모르는 세트를 고쳐서 다시 체크하면 고친 것을 보낸다', async () => {
    const app = open({ manualRir: 2 })
    app.server.next = ['lost']
    app.server.isReadable = false
    await assert.rejects(app.check())
    app.screen.row = { ...app.screen.row, manualRir: 0, weightKg: 85 }
    await app.check()
    await app.settled()
    assert.deepEqual(app.server.log.at(-1), 'PATCH {"weightKg":85,"manualRir":0}')
    assert.deepEqual([app.shown, app.server.sets.length, app.server.sets[0].weightKg], [0, 1, 85])
  })

  test('고치지 않고 다시 체크했는데 서버 값이 다르면 덮지 않는다', async () => {
    const app = open({ manualRir: 2 })
    app.server.next = ['lost']
    app.server.isReadable = false
    await assert.rejects(app.check())
    app.server.change(app.server.sets[0], { manualRir: 4, weightKg: 90 })
    await app.check()
    await app.settled()
    assert.equal(app.server.log.some((it) => it.startsWith('PATCH')), false)
    assert.deepEqual([app.shown, app.screen.row.weightKg, app.screen.row.unsavedRir], [4, 90, { value: 2, isUnknown: false }])
  })
})

describe('RIR을 모르는 이전 서버', () => {
  const old = (patch: Partial<SetRow> = {}) => {
    const app = open(patch)
    app.server.hasRir = false
    return app
  }

  test('세트는 완료되고 RIR만 저장하지 못한 것으로 남는다. 다시 보내지 않는다', async () => {
    const app = old({ manualRir: 2 })
    await app.check()
    assert.deepEqual([app.screen.row.savedId, app.screen.row.manualRir, app.screen.row.unsavedRir], [101, null, { value: 2, isUnknown: false }])
    assert.deepEqual([app.server.log.length, app.told], [1, ['unsupported']])
  })

  test('완료한 뒤에 적어도 같고, 새 서버가 되면 저장된다', async () => {
    const app = old()
    await app.check()
    assert.deepEqual(app.told, [])
    await app.rir(3)
    assert.deepEqual([app.screen.row.manualRir, app.screen.row.unsavedRir, app.told], [null, { value: 3, isUnknown: false }, ['unsupported']])
    app.server.hasRir = true
    app.reopen()
    assert.deepEqual(app.screen.row.unsavedRir, { value: 3, isUnknown: false })
    await app.rir(3)
    assert.deepEqual([app.shown, app.screen.row.unsavedRir], [3, undefined])
  })

  test('실패로 표시하면 실패 세트로는 저장되고, 저장되지 않은 자동 0은 보이지 않는다. 푸는 것은 알릴 일이 아니다', async () => {
    const app = old()
    await app.check()
    await app.kind('FAIL')
    assert.deepEqual([app.screen.row.targetReps, app.screen.row.toFailure, app.shown, app.told], [10, false, null, ['unsupported']])
    await app.kind('MAIN')
    assert.deepEqual([app.screen.row.targetReps, app.told.length], [null, 1])
  })
})
