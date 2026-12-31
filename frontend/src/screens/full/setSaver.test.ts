import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { ReactElement, ReactNode } from 'react'
import { createServer } from 'vite'
import type { ViteDevServer } from 'vite'
import { ApiError } from '../../api/errors.ts'
import type { CreateSetRequest, UpdateSetRequest, WorkoutSession } from '../../api/types.ts'
import { rirOf } from './rir.ts'
import type { UnsavedRir } from './rir.ts'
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
  /** 다시 읽은 답이 오기까지. 그 사이 서버가 바뀌어도 답은 읽을 때의 것이다 */
  readMs = 1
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
    const [record, isReadable] = [this.record, this.isReadable]
    await later(this.readMs)
    if (!isReadable) throw new ApiError(0, 'NETWORK_ERROR', '서버에 연결하지 못했어요')
    return record
  }

  /** 서버에 쓰는 요청들 */
  get writes() {
    return this.log.filter((it) => it !== 'GET')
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
  /** 알릴 때 함께 준, 적으려던 값 */
  const toldValues: (number | null | undefined)[] = []
  const fails: string[] = []
  const screen = { row: { ...emptyRow(), clientSetId: 'a', weightKg: 80, reps: 10, ...patch } as SetRow, isHere: true, stats: 0 }
  const view: SetView = {
    current: () => (screen.isHere ? screen.row : null),
    update: (_id, change) => {
      if (screen.isHere) screen.row = { ...screen.row, ...change(screen.row) }
    },
    statsChanged: () => void screen.stats++,
    told: (result, value) => {
      if (result === null || result === 'saved') return
      told.push(result)
      toldValues.push(value)
    },
    fail: (err) => void fails.push((err as Error).message),
  }
  const target = () => ({ sessionId: SESSION, card, row: screen.row, userId: USER })
  const edit = (wanted: Partial<SetValues>) => {
    const before = target()
    const change = changeFor(card, wanted)
    screen.row = { ...screen.row, ...change, edited: true }
    return saver.edit(before, change, view)
  }
  return {
    server,
    saver,
    told,
    toldValues,
    fails,
    screen,
    edit,
    check: () => saver.complete(target(), null, view),
    uncheck: async () => {
      await saver.remove(SESSION, card, screen.row as SetRow & { savedId: number })
      screen.row = { ...screen.row, ...uncheckedRow(screen.row) }
      dropRirs(USER, ['a'])
    },
    /** RIR을 고르거나 지운다(null) */
    rir: (manualRir: number | null) => saver.changeRir(target(), manualRir, view),
    giveUp: () => saver.giveUpRir(target(), view),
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

  test('저장된 세트의 서버 번호를 돌려준다. 답을 잃고 다시 눌러도 그 세트이고, 풀었다 다시 하면 다른 번호다', async () => {
    const app = open()
    app.server.next = ['lost']
    app.server.isReadable = false
    await assert.rejects(app.check())
    app.server.isReadable = true
    const first = await app.check()
    assert.deepEqual([first, app.screen.row.savedId, app.server.sets.length], [app.server.sets[0].id, first, 1])
    await app.uncheck()
    const second = await app.check()
    assert.notEqual(second, first)
    assert.deepEqual([second, app.screen.row.clientSetId], [app.server.sets[0].id, 'a'])
    // 화면을 떠난 뒤에 저장돼도 알 수 있다
    await app.uncheck()
    const saving = app.check()
    app.screen.isHere = false
    assert.equal(await saving, app.server.sets[0].id)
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
    // 내가 적은 것이라 다른 곳에서 바뀌었다고 하지 않는다
    assert.deepEqual(app.told, ['unknown'])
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
    void app.rir(null)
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
    void app.rir(0)
    app.screen.row = { ...app.screen.row, weightKg: 85 }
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

/** 저장된 RIR이 {@code base}인 세트에 {@code tried}를 적었는데 저장되지 않았다 */
async function unsaved(base: number | null, tried: number | null, outcome: 'dropped' | 'lost' | '500', isReadable = false) {
  const app = open({ manualRir: base })
  await app.check()
  app.server.next = [outcome]
  app.server.isReadable = isReadable
  await app.rir(tried)
  app.server.isReadable = true
  app.server.log.length = 0
  app.told.length = 0
  return app
}

describe('저장하지 못한 RIR을 그만둘 때', () => {
  const PAIRS = [[3, 1], [3, 0], [0, 2], [null, 2], [3, null], [0, null]] as const

  test('저장하지 못한 것이 확실하면 아무 요청도 없이 저장된 값으로 남는다. 다시 열어도 돌아오지 않는다', async () => {
    for (const [base, tried] of PAIRS) {
      const app = await unsaved(base, tried, '500', true)
      assert.deepEqual(app.screen.row.unsavedRir, { value: tried, isUnknown: false })
      await app.giveUp()
      assert.deepEqual([app.server.log, app.shown, app.saved[0], app.screen.row.unsavedRir], [[], base, base, undefined])
      app.reopen()
      assert.deepEqual([app.shown, app.screen.row.unsavedRir, keptRirs(USER).size], [base, undefined, 0])
    }
  })

  test('저장됐는지 모르면 읽기만 한다. 실은 저장돼 있던 값을 전에 확인한 값으로 덮지 않는다', async () => {
    for (const [base, tried] of PAIRS) {
      for (const outcome of ['lost', 'dropped'] as const) {
        const app = await unsaved(base, tried, outcome)
        assert.deepEqual(app.screen.row.unsavedRir, { value: tried, isUnknown: true })
        const onServer = outcome === 'lost' ? tried : base
        await app.giveUp()
        assert.deepEqual(app.server.log, ['GET'], `${base} → ${tried} ${outcome}`)
        assert.deepEqual([app.shown, app.saved[0], app.screen.row.unsavedRir, app.told], [onServer, onServer, undefined, []])
        app.reopen()
        assert.deepEqual([app.shown, app.screen.row.unsavedRir], [onServer, undefined])
      }
    }
  })

  test('그 사이 다른 기기에서 고쳤으면 그 값이 남고, 그 값을 보인다', async () => {
    for (const other of [4, 0, null]) {
      const app = await unsaved(3, 1, 'lost')
      app.server.change(app.server.sets[0], { manualRir: other })
      await app.giveUp()
      assert.deepEqual([app.server.writes, app.saved[0], app.shown], [[], other, other])
    }
  })

  test('읽지도 못하면 저장된 값을 모른다고 두고, 다시 확인하면 읽기만 한다', async () => {
    const app = await unsaved(3, 1, 'lost')
    app.server.isReadable = false
    const giving = app.giveUp()
    assert.deepEqual([app.screen.row.unsavedRir, keptRirs(USER).size], [{ isUnknown: true, isReading: true }, 0])
    await giving
    assert.deepEqual([app.screen.row.unsavedRir, app.told], [{ isUnknown: true } satisfies UnsavedRir, ['unread']])
    app.server.isReadable = true
    await app.giveUp()
    assert.deepEqual([app.server.log, app.shown, app.screen.row.unsavedRir], [['GET', 'GET'], 1, undefined])
  })

  test('다시 읽은 답의 RIR을 읽을 수 없어도 모르는 채로 둔다', async () => {
    const app = await unsaved(3, 1, 'lost')
    app.server.readAs = (set) => ({ ...set, effectiveRir: undefined })
    await app.giveUp()
    assert.deepEqual([app.server.log, app.screen.row.unsavedRir, app.told], [['GET'], { isUnknown: true }, ['unread']])
    // 다음에 무게를 고친 답이 알려 준다
    await app.edit({ weightKg: 85 })
    assert.deepEqual([app.shown, app.screen.row.unsavedRir], [1, undefined])
  })

  test('늦게 읽은 값이 그 사이 새로 고른 것을 덮지 않는다', async () => {
    for (const next of [2, 0, null]) {
      const app = await unsaved(3, 1, 'lost')
      app.server.readMs = 15
      const giving = app.giveUp()
      const changing = app.rir(next)
      await later(5)
      assert.deepEqual([app.screen.row.manualRir, app.screen.row.unsavedRir], [next, undefined])
      await giving
      assert.deepEqual([app.screen.row.manualRir, app.screen.row.unsavedRir], [next, undefined])
      await changing
      assert.deepEqual([app.shown, app.server.log], [next, ['GET', `PATCH {"manualRir":${next}}`]])
    }
  })

  test('이전 서버에서도 쓰지 않는다', async () => {
    const app = open()
    app.server.hasRir = false
    await app.check()
    await app.rir(3)
    app.server.log.length = 0
    await app.giveUp()
    assert.deepEqual([app.server.log, app.screen.row.unsavedRir, app.screen.row.manualRir], [[], undefined, null])

    app.server.next = ['lost']
    app.server.isReadable = false
    await app.rir(3)
    app.server.isReadable = true
    app.server.log.length = 0
    await app.giveUp()
    assert.deepEqual([app.server.log, app.screen.row.unsavedRir, app.screen.row.manualRir], [['GET'], undefined, null])
  })
})

describe('고르는 자리의 버튼', () => {
  type Element = ReactElement<{ children?: ReactNode; onClick?: (e: { detail: number }) => void; 'aria-pressed'?: boolean }>
  let vite: ViteDevServer
  let RirPicker: (props: object) => ReactNode
  // JSX와 CSS 모듈은 Node가 바로 읽지 못해 Vite로 읽는다
  before(async () => {
    const root = fileURLToPath(new URL('../../..', import.meta.url))
    vite = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
    ;({ RirPicker } = (await vite.ssrLoadModule('/src/screens/full/RirPicker.tsx')) as { RirPicker: typeof RirPicker })
  })
  after(() => vite.close())

  /** 그려진 버튼들 — 적힌 말과 손가락으로 누르면 하는 일 */
  const buttonsOf = (node: ReactNode): { text: string; press: () => void; isOn: boolean | undefined }[] => {
    if (Array.isArray(node)) return node.flatMap(buttonsOf)
    if (typeof node !== 'object' || node === null || !('props' in node)) return []
    const { type, props } = node as Element
    if (typeof type === 'function') return buttonsOf((type as (props: object) => ReactNode)(props))
    if (type !== 'button') return buttonsOf(props.children)
    return [{ text: String(props.children), press: () => props.onClick!({ detail: 1 }), isOn: props['aria-pressed'] }]
  }
  const drawn = (app: ReturnType<typeof open>) => {
    const { manualRir: value, unsavedRir } = app.screen.row
    return buttonsOf(RirPicker({ value, unsaved: unsavedRir, onChange: (next: number | null) => void app.rir(next), onGiveUp: () => void app.giveUp() }))
  }
  const press = async (app: ReturnType<typeof open>, text: string) => {
    drawn(app).find((it) => it.text === text)!.press()
    await app.settled()
  }
  const on = (app: ReturnType<typeof open>) => drawn(app).filter((it) => it.isOn).map((it) => it.text)

  test('그만두는 버튼을 누르면 쓰는 요청이 없다 — 확실한 실패는 요청이 아예 없고, 모르면 읽기 한 번이다', async () => {
    for (const [base, tried, outcome, name, log] of [
      [3, 1, '500', '저장된 값 유지', []],
      [null, 2, '500', '입력 취소', []],
      [3, null, '500', '저장된 값 유지', []],
      [3, 1, 'lost', '그만두기', ['GET']],
      [0, null, 'lost', '그만두기', ['GET']],
    ] as const) {
      const app = await unsaved(base, tried, outcome, outcome === '500')
      const saved = app.saved[0]
      await press(app, name)
      assert.deepEqual([app.server.log, app.saved[0], app.shown, app.screen.row.unsavedRir], [log, saved, saved, undefined])
    }
  })

  test('다시 시도는 적으려던 값을, 지우기와 숫자는 고른 값을 보낸다', async () => {
    for (const [name, sent] of [['다시 시도', 0], ['지우기', null], ['3', 3], ['4+', 4]] as const) {
      const app = await unsaved(3, 0, 'lost')
      await press(app, name)
      assert.deepEqual([app.server.log, app.shown], [[`PATCH {"manualRir":${sent}}`], sent])
    }
  })

  test('저장된 값을 모르면 어느 숫자도 고른 것으로 보이지 않는다. 읽는 중에는 누를 것이 숫자와 지우기뿐이다', async () => {
    const known = await unsaved(3, 1, '500', true)
    assert.deepEqual(on(known), ['3'])
    const app = await unsaved(3, 1, 'lost')
    assert.deepEqual(on(app), [])
    app.server.isReadable = false
    const giving = app.giveUp()
    assert.deepEqual(drawn(app).map((it) => it.text), ['지우기', '0', '1', '2', '3', '4+'])
    await giving
    assert.deepEqual([on(app), drawn(app).some((it) => it.text === '다시 확인')], [[], true])
    app.server.isReadable = true
    await press(app, '다시 확인')
    assert.deepEqual([on(app), app.server.writes], [['1'], []])
    // 전에 적은 적이 없던 세트도, 저장돼 있을지 모르니 지울 수 있다
    assert.equal(drawn(await unsaved(null, 2, 'lost')).some((it) => it.text === '지우기'), true)
    assert.equal(drawn(await unsaved(null, 2, '500', true)).some((it) => it.text === '지우기'), false)
  })
})

describe('저장하지 못한 RIR을 다시 시도할 때', () => {
  test('적으려던 값만 그대로 보낸다 — 0과 지우기도', async () => {
    for (const [base, tried] of [[3, 1], [3, 0], [3, null], [null, 4]] as const) {
      for (const isReadable of [true, false]) {
        const app = await unsaved(base, tried, 'dropped', isReadable)
        await app.rir(app.screen.row.unsavedRir!.value!)
        assert.deepEqual([app.server.log, app.shown], [[`PATCH {"manualRir":${tried}}`], tried])
        assert.deepEqual([app.screen.row.unsavedRir, keptRirs(USER).size], [undefined, 0])
      }
    }
  })

  test('저장된 숫자를 고르는 것은 그만두기와 다르다 — 저장됐는지 모르면 고른 대로 보내고, 알면 보낼 것이 없다', async () => {
    const unknown = await unsaved(3, 1, 'lost')
    await unknown.rir(3)
    assert.deepEqual([unknown.server.log, unknown.shown], [['PATCH {"manualRir":3}'], 3])
    const known = await unsaved(3, 1, '500', true)
    await known.rir(3)
    assert.deepEqual([known.server.log, known.shown, known.screen.row.unsavedRir, keptRirs(USER).size], [[], 3, undefined, 0])
  })

  test('알릴 때 적으려던 값을 함께 준다. 지우려던 것은 null이다', async () => {
    for (const tried of [1, 0, null]) {
      const app = open({ manualRir: 3 })
      await app.check()
      app.server.next = ['500']
      await app.rir(tried)
      assert.deepEqual([app.told, app.toldValues], [['failed'], [tried]])
    }
  })

  test('세트가 없어졌으면 전에 확인한 값을 저장된 값이라고 하지 않는다', async () => {
    const app = open({ manualRir: 3 })
    await app.check()
    app.server.sets = []
    await app.rir(1)
    assert.deepEqual([app.screen.row.unsavedRir, app.fails, app.told], [{ value: 1, isUnknown: true }, ['세트를 찾을 수 없어요'], []])
  })
})

describe('저장한 답에 다른 기기에서 고친 것이 있을 때', () => {
  type Before = { manualRir: number | null; kind?: SetKind }
  const CASES: [string, Before, UpdateSetRequest][] = [
    ['3 → 1', { manualRir: 3 }, { manualRir: 1 }],
    ['3 → 0', { manualRir: 3 }, { manualRir: 0 }],
    ['3 → 지움', { manualRir: 3 }, { manualRir: null }],
    ['적지 않음 → 2', { manualRir: null }, { manualRir: 2 }],
    ['일반 → 워밍업', { manualRir: 3 }, { isWarmup: true }],
    ['일반 → 실패', { manualRir: 3 }, { targetReps: 12, toFailure: true }],
    ['실패 → 일반', { manualRir: 3, kind: 'FAIL' }, { targetReps: 0, reps: 10 }],
    ['워밍업 → 일반', { manualRir: 3, kind: 'WARMUP' }, { isWarmup: false }],
  ]
  for (const [name, { manualRir, kind }, change] of CASES) {
    test(`${name} — 무게만 고쳐도 화면이 서버와 같아진다. 더 보내거나 읽지 않는다`, async () => {
      const app = open({ manualRir })
      await app.check()
      if (kind) await app.kind(kind)
      app.server.change(app.server.sets[0], change)
      app.server.log.length = 0
      await app.edit({ weightKg: 85 })
      const saved = app.server.sets[0]
      assert.equal(app.shown, app.server.effective(saved))
      for (const key of ['weightKg', 'reps', 'isWarmup', 'targetReps', 'manualRir', 'toFailure'] as const) assert.equal(app.screen.row[key], saved[key], key)
      assert.deepEqual(app.server.log, ['PATCH {"weightKg":85}'])
      assert.deepEqual([app.told, app.fails, app.screen.row.unsavedRir], [['replaced'], [], undefined])
    })
  }

  test('워밍업 · 실패가 돼 숨은 RIR은 지워진 것이 아니다. 돌아오면 그 값이다', async () => {
    for (const change of [{ isWarmup: true }, { targetReps: 12, toFailure: true as const }]) {
      const app = open({ manualRir: 3 })
      await app.check()
      app.server.change(app.server.sets[0], change)
      await app.edit({ weightKg: 85 })
      assert.equal(app.screen.row.manualRir, 3)
      await app.kind('MAIN')
      assert.equal(app.shown, 3)
    }
  })

  test('RIR만 고쳐도 다른 칸이 맞춰진다. 통계는 통계에 드는 값이 달라졌을 때만 다시 읽는다', async () => {
    const app = open({ manualRir: 3 })
    await app.check()
    app.server.change(app.server.sets[0], { weightKg: 90 })
    await app.rir(1)
    assert.deepEqual([app.screen.row.weightKg, app.shown, app.screen.stats, app.told], [90, 1, 1, ['replaced']])
    app.server.change(app.server.sets[0], { bodyWeightKg: 71 })
    await app.rir(2)
    assert.deepEqual([app.screen.row.bodyWeightKg, app.shown, app.screen.stats], [71, 2, 1])
    await app.rir(0)
    assert.deepEqual([app.screen.stats, app.told.length, app.server.log.includes('GET')], [1, 2, false])
  })

  test('앞 요청을 기다리는 사이 적거나 지운 RIR은 그 답이 덮지 않는다', async () => {
    for (const next of [2, 0, null]) {
      const app = open({ manualRir: 3 })
      await app.check()
      app.server.change(app.server.sets[0], { manualRir: 1 })
      app.server.next = [['ok', 5], ['ok', 20]]
      const first = app.edit({ weightKg: 85 })
      void app.rir(next)
      await first
      assert.equal(app.screen.row.manualRir, next)
      await app.settled()
      assert.deepEqual([app.shown, app.saved[0], app.screen.row.weightKg], [next, next, 85])
      assert.deepEqual([app.server.log.slice(1), app.told], [['PATCH {"weightKg":85}', `PATCH {"manualRir":${next}}`], []])
    }
  })

  test('빠르게 잇달아 고치는 사이 늦은 답이 와도 마지막에 고른 것이 남는다', async () => {
    const app = open({ manualRir: 3 })
    await app.check()
    app.server.change(app.server.sets[0], { manualRir: 1, reps: 12 })
    app.server.next = [['ok', 12], ['ok', 8], ['ok', 2]]
    const seen: (number | null)[] = []
    for (const change of [() => app.edit({ weightKg: 85 }), () => app.rir(2), () => app.edit({ weightKg: 90 }), () => app.rir(4)]) {
      void change().then(() => seen.push(app.screen.row.manualRir))
    }
    await app.settled()
    assert.deepEqual([seen, app.shown], [[4, 4, 4, 4], 4])
    assert.deepEqual([app.screen.row.weightKg, app.screen.row.reps], [90, 12])
  })

  test('저장하지 못한 RIR이 있으면 저장된 값만 새로 맞추고, 적으려던 값은 남긴다', async () => {
    for (const [other, left] of [[4, { value: 1, isUnknown: false }], [null, { value: 1, isUnknown: false }], [1, undefined]] as const) {
      const app = await unsaved(3, 1, '500', true)
      app.server.change(app.server.sets[0], { manualRir: other })
      await app.edit({ weightKg: 85 })
      assert.deepEqual([app.shown, app.screen.row.unsavedRir, keptRirs(USER).size], [other, left, left ? 1 : 0])
      assert.deepEqual(app.server.log, ['PATCH {"weightKg":85}'])
    }
  })

  test('이전 서버와 이상한 답에 없는 RIR은 비우지 않는다', async () => {
    for (const body of [
      (set: object) => ({ ...set, manualRir: undefined, toFailure: undefined, effectiveRir: undefined }),
      (set: object) => ({ ...set, manualRir: undefined }),
      (set: object) => ({ ...set, manualRir: null, effectiveRir: 2 }),
    ]) {
      const app = open({ manualRir: 3 })
      await app.check()
      app.server.next = [{ body }]
      await app.edit({ weightKg: 85 })
      assert.deepEqual([app.screen.row.weightKg, app.shown, app.told, app.fails], [85, 3, [], []])
      assert.deepEqual(app.server.log.slice(1), ['PATCH {"weightKg":85}'])
    }
  })
})

describe('완료 체크의 답을 기다리는 사이 RIR을 지우면', () => {
  const partial = (set: object) => ({ ...set, effectiveRir: undefined })
  const contrary = (set: object) => ({ ...set, manualRir: null })
  /** 적은 채로 체크하고, 답이 오기 전에 차례로 고른다 */
  const during = async (sent: number | null, steps: (number | null)[], outcome: Outcome = 'ok', set: (server: Server) => void = () => {}) => {
    const app = open({ manualRir: sent })
    app.server.next = [[outcome, 10]]
    set(app.server)
    const checked = app.check()
    for (const step of steps) void app.rir(step)
    await checked
    await app.settled()
    return app
  }

  test('정상 답이면 이어서 지운다. 지운 뒤 다시 적었으면 마지막 값만 보낸다', async () => {
    for (const [sent, steps] of [[3, [null]], [0, [null]], [3, [null, 0]], [3, [null, 2]], [0, [null, 4]]] as const) {
      const app = await during(sent, [...steps])
      const last = steps.at(-1)!
      assert.deepEqual(app.server.log, [`POST {"rir":${sent}}`, `PATCH {"manualRir":${last}}`])
      assert.deepEqual([app.shown, app.saved[0], app.screen.row.unsavedRir, app.told, keptRirs(USER).size], [last, last, undefined, [], 0])
    }
    // 되돌려 놓았으면 보낼 것이 없다
    assert.deepEqual((await during(3, [null, 3])).server.log, ['POST {"rir":3}'])
  })

  for (const [name, body] of [['일부가 없는 답', partial], ['모순된 답', contrary]] as const) {
    test(`${name}이고 다시 읽어도 같으면 — 지워진 것으로 보이지 않고, 지우려던 것이 남고, 저절로 보내지 않는다`, async () => {
      for (const [sent, steps] of [[3, [null]], [0, [null]], [3, [null, 0]], [3, [null, 2]], [3, [2, null]]] as const) {
        const app = await during(sent, [...steps], { body }, (server) => (server.readAs = body))
        const last = steps.at(-1)!
        assert.deepEqual(app.server.log, [`POST {"rir":${sent}}`, 'GET'])
        assert.deepEqual([app.screen.row.unsavedRir, app.told, app.toldValues], [{ value: last, isUnknown: true }, ['unknown'], [last]])
        assert.deepEqual([...keptRirs(USER)], [['a', last]])
        // 세트의 완료와 무게 · 횟수는 그대로다
        assert.deepEqual([app.screen.row.savedId, app.screen.row.weightKg, app.screen.row.reps, app.fails], [101, 80, 10, []])
        assert.equal(app.server.sets.length, 1)
      }
    })
  }

  test('다시 읽지 못해도 같다', async () => {
    const app = await during(3, [null], { body: partial }, (server) => (server.isReadable = false))
    assert.deepEqual([app.server.log, app.screen.row.unsavedRir, app.told], [['POST {"rir":3}', 'GET'], { value: null, isUnknown: true }, ['unknown']])
  })

  test('무게도 고쳤으면 무게만 이어서 보낸다. 그 답으로 RIR을 알게 돼도 저절로 지우지 않는다', async () => {
    const app = open({ manualRir: 3 })
    app.server.next = [[{ body: partial }, 10]]
    app.server.isReadable = false
    const checked = app.check()
    void app.rir(null)
    app.screen.row = { ...app.screen.row, weightKg: 85 }
    await checked
    await app.settled()
    assert.deepEqual(app.server.log, ['POST {"rir":3}', 'GET', 'PATCH {"weightKg":85}'])
    assert.deepEqual([app.shown, app.screen.row.weightKg, app.screen.row.unsavedRir], [3, 85, { value: null, isUnknown: false }])
    assert.deepEqual([app.told, [...keptRirs(USER)]], [['unknown'], [['a', null]]])
  })

  test('남은 것을 다시 시도하면 null을 한 번 보내고, 그만두면 읽기만 한다', async () => {
    const start = async () => {
      const app = await during(3, [null], { body: partial }, (server) => (server.readAs = partial))
      app.server.readAs = (set) => set
      app.server.log.length = 0
      return app
    }
    const retried = await start()
    await retried.rir(null)
    assert.deepEqual([retried.server.log, retried.shown, retried.saved[0]], [['PATCH {"manualRir":null}'], null, null])
    assert.deepEqual([retried.screen.row.unsavedRir, keptRirs(USER).size], [undefined, 0])

    const gaveUp = await start()
    await gaveUp.giveUp()
    assert.deepEqual([gaveUp.server.log, gaveUp.shown, gaveUp.saved[0]], [['GET'], 3, 3])
    gaveUp.reopen()
    assert.deepEqual([gaveUp.shown, gaveUp.screen.row.unsavedRir], [3, undefined])
  })

  test('처음부터 적지 않았으면 RIR이 이상한 답이 와도 지우려던 것이 생기지 않는다', async () => {
    const app = await during(null, [], { body: partial }, (server) => (server.readAs = partial))
    assert.deepEqual([app.screen.row.unsavedRir, app.told, keptRirs(USER).size, app.server.log], [undefined, [], 0, ['POST {}']])
    // 적었다가 지웠으면 다르다
    const cleared = await during(null, [2, null], { body: partial }, (server) => (server.readAs = partial))
    assert.deepEqual([cleared.screen.row.unsavedRir, cleared.told], [{ value: null, isUnknown: true }, ['unknown']])
  })

  test('서버가 null이라고 답하면 지워진 것이고, 이전 서버면 지울 것이 없다', async () => {
    const saved = await during(null, [2, null])
    assert.deepEqual([saved.server.log, saved.shown, saved.screen.row.unsavedRir, keptRirs(USER).size], [['POST {}'], null, undefined, 0])
    const old = await during(3, [null], 'ok', (server) => (server.hasRir = false))
    assert.deepEqual([old.server.log, old.screen.row.manualRir, old.screen.row.unsavedRir, old.told], [['POST {"rir":3}'], null, undefined, []])
  })

  test('답을 잃고 지운 뒤 다시 체크했는데 그 사이 다른 기기에서 고쳤으면 덮지 않는다', async () => {
    const app = open({ manualRir: 3 })
    app.server.next = ['lost']
    app.server.isReadable = false
    await assert.rejects(app.check())
    app.server.isReadable = true
    await app.rir(null)
    app.server.change(app.server.sets[0], { manualRir: 1 })
    await app.check()
    await app.settled()
    assert.deepEqual(app.server.log, ['POST {"rir":3}', 'GET', 'POST {}'])
    assert.deepEqual([app.shown, app.screen.row.unsavedRir, app.server.sets.length], [1, { value: null, isUnknown: false }, 1])
  })

  test('답이 오기 전에 새로고침해도 지우려던 것이 남는다', async () => {
    const app = open({ manualRir: 3 })
    app.server.next = [['ok', 15]]
    void app.check()
    void app.rir(null)
    await later(5)
    // 화면이 사라졌다. 서버에는 처음 보낸 3이 있다
    app.reopen()
    assert.deepEqual([app.shown, app.screen.row.unsavedRir], [3, { value: null, isUnknown: false }])
    await app.settled()
  })

  test('답을 잃은 뒤 지우고 다시 열어도 남는다', async () => {
    const app = open({ manualRir: 3 })
    app.server.next = ['lost']
    app.server.isReadable = false
    await assert.rejects(app.check())
    await app.rir(null)
    app.reopen()
    assert.deepEqual([app.shown, app.screen.row.unsavedRir], [3, { value: null, isUnknown: false }])
  })

  test('다른 날로 옮겼거나 다녀온 뒤에 답이 와도 이어서 지운다', async () => {
    for (const isBack of [false, true]) {
      const app = open({ manualRir: 3 })
      app.server.next = [['ok', 15]]
      const checked = app.check()
      void app.rir(null)
      await later(5)
      app.screen.isHere = false
      if (isBack) app.reopen()
      app.screen.isHere = isBack
      await checked
      await app.settled()
      assert.deepEqual([app.server.log.filter((it) => it !== 'GET'), app.saved[0]], [['POST {"rir":3}', 'PATCH {"manualRir":null}'], null])
      assert.equal(keptRirs(USER).size, 0)
      if (isBack) assert.deepEqual([app.shown, app.screen.row.unsavedRir], [null, undefined])
    }
  })

  test('새로고침한 뒤 새로 적었으면 전에 남긴 것은 지난 것이다', async () => {
    const app = open({ manualRir: 3 })
    app.server.next = ['dropped']
    await assert.rejects(app.check())
    await app.rir(null)
    assert.deepEqual([...keptRirs(USER)], [['a', null]])
    // 다시 열면 체크하지 않은 줄이 임시 저장에서 돌아온다. 거기에 2를 적고 체크한다
    const again = open({ manualRir: 2 })
    await again.check()
    await again.settled()
    assert.deepEqual([again.server.log, again.shown, keptRirs(USER).size], [['POST {"rir":2}'], 2, 0])
  })

  test('체크하기 전에 적었다 지운 것은 따로 남기지 않는다', async () => {
    const app = open({ manualRir: 3 })
    await app.rir(null)
    assert.deepEqual([keptRirs(USER).size, app.server.log], [0, []])
    await app.check()
    assert.deepEqual([app.server.log, app.shown], [['POST {}'], null])
  })
})
