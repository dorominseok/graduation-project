import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { request, stopRefresh } from '../../api/client.ts'
import { boundToLogin, currentLogin, endLogin, startLogin } from '../../api/login.ts'
import * as routineApi from '../../api/routines.ts'
import { finishSaves, unfinishedSaves } from '../../api/saves.ts'
import type { WorkoutSession } from '../../api/types.ts'
import { AllRoutineEdits } from '../../app/routineEdits.ts'
import { fakeStorage, json, later, openServer, refused, tick, tokenOf } from '../../testing/fakeServer.ts'
import type { FakeServer } from '../../testing/fakeServer.ts'
import { emptyRow } from './sessionPlan.ts'
import type { SetRow } from './sessionPlan.ts'
import { SetSaver } from './setSaver.ts'
import type { RirResult, SetView } from './setSaver.ts'
import { keptRirs } from './unsavedRir.ts'

/** 줄 세워 보내는 것들을 실제 요청과 함께 돌려, 로그인이 끝나면 어떻게 되는지 본다(결정 기록 D-52) */

const A = 1
const SESSION = 9
const SET = 101
const card = { exerciseId: 5, round: 1, measureType: 'WEIGHT_REPS' } as const

let server: FakeServer
beforeEach(() => {
  globalThis.localStorage = fakeStorage()
  server = openServer()
  startLogin(tokenOf(A, 'first'))
})
afterEach(() => {
  endLogin('left')
  stopRefresh()
  server.close()
})

const bodies = () => server.sent.map(({ init }) => (init.body ? JSON.parse(String(init.body)) : null))
/** 나갔다가 같은 사람이 다시 들어온다. 로그인은 서버의 답을 받아야 시작하므로, 빨라도 줄 서 있던 것이 모두 그만둔 뒤다 */
const comeBack = async () => {
  endLogin('left')
  await tick()
  startLogin(tokenOf(A, 'again'))
}

describe('세트 수정', () => {
  const setOf = (change: object) => ({
    id: SET,
    sessionId: SESSION,
    exerciseId: card.exerciseId,
    round: card.round,
    clientSetId: 'a',
    weightKg: 80,
    reps: 10,
    durationSec: null,
    isWarmup: false,
    targetReps: null,
    bodyWeightKg: null,
    manualRir: null,
    toFailure: false,
    effectiveRir: null,
    recordedAt: '2026-12-31T10:00:00Z',
    ...change,
  })
  function open() {
    const saver = new SetSaver({
      getSession: (id) => request<WorkoutSession>(`/sessions/${id}`),
      addSet: (id, body) => request(`/sessions/${id}/sets`, { method: 'POST', body }),
      updateSet: (id, setId, body) => request(`/sessions/${id}/sets/${setId}`, { method: 'PATCH', body }),
      deleteSet: (id, setId) => request(`/sessions/${id}/sets/${setId}`, { method: 'DELETE' }),
    })
    const told: [RirResult, (number | null)?][] = []
    const fails: string[] = []
    const screen = { row: { ...emptyRow(), clientSetId: 'a', weightKg: 80, reps: 10, savedId: SET } as SetRow }
    const view: SetView = {
      current: () => screen.row,
      update: (_id, change) => void (screen.row = { ...screen.row, ...change(screen.row) }),
      statsChanged: () => undefined,
      told: (result, value) => void told.push([result, value]),
      fail: (err) => void fails.push((err as Error).message),
    }
    const target = () => ({ sessionId: SESSION, card, row: screen.row, userId: A })
    return {
      saver,
      fails,
      screen,
      weigh: (weightKg: number) => {
        const before = target()
        screen.row = { ...screen.row, weightKg }
        return saver.edit(before, { weightKg }, view)
      },
      rir: (value: number | null) => saver.changeRir(target(), value, view),
    }
  }

  test('로그인이 이어지면 적은 순서대로 모두 나간다', async () => {
    const app = open()
    server.answers = [71, 72, 73].map((weightKg) => json(setOf({ weightKg })))
    await Promise.all([app.weigh(71), app.weigh(72), app.weigh(73)])
    assert.deepEqual(bodies(), [{ weightKg: 71 }, { weightKg: 72 }, { weightKg: 73 }])
    assert.equal(app.screen.row.weightKg, 73)
  })

  test('나가면 줄 서 있던 것은 나가지 않는다. 같은 사람이 바로 다시 들어와도 그렇고, 줄은 비고 오류로 알리지 않는다', async () => {
    const app = open()
    const slow = later()
    server.answers = [slow.answer]
    const edits = [app.weigh(71), app.weigh(72), app.rir(2)]
    await tick()
    await comeBack()
    await Promise.all(edits)
    await app.saver.edits.idle()
    slow.give(setOf({ weightKg: 71 }))
    await tick()
    assert.deepEqual(
      server.sent.filter(({ init }) => init.method !== 'GET').map(({ init }) => JSON.parse(String(init.body))),
      [{ weightKg: 71 }],
    )
    assert.deepEqual(new Set(app.fails), new Set(['']))
  })

  test('보내지 못한 RIR은 그 사람의 것으로 남아, 다시 들어와 열면 보인다', async () => {
    const app = open()
    server.answers = [later().answer]
    const edits = [app.weigh(71), app.rir(2)]
    await tick()
    endLogin('expired')
    await Promise.all(edits)
    assert.deepEqual([...keptRirs(A)], [['a', 2]])
  })

  test('로그아웃은 줄 서 있던 것까지 기다린다', async () => {
    const app = open()
    const first = later()
    const second = later()
    server.answers = [first.answer, second.answer]
    void app.weigh(71)
    void app.weigh(72)
    await tick()
    const login = currentLogin()!
    const finished = finishSaves(login, 3_000)
    first.give(setOf({ weightKg: 71 }))
    while (server.sent.length < 2) await tick()
    second.give(setOf({ weightKg: 72 }))
    await finished
    assert.deepEqual([unfinishedSaves(login), bodies()], ['none', [{ weightKg: 71 }, { weightKg: 72 }]])
  })
})

describe('루틴 수정', () => {
  const routine = (plannedSets: number) => ({
    id: 1,
    routineDate: '2026-12-31',
    items: [{ id: 11, exerciseId: 100, plannedSets, removed: false }],
  })

  test('나가면 줄 서 있던 것은 나가지 않고, 기다리던 쪽은 모두 끝난다', async () => {
    const all = new AllRoutineEdits(routineApi)
    const told: string[] = []
    const edits = all.of(1)
    edits.watch({ show: () => undefined, tell: (message) => told.push(message) })
    server.answers = [json(routine(3)), later().answer]
    await edits.refresh()
    const [sets, swap] = [edits.changeSets(11, 4), edits.swap(11, 200)]
    await tick()
    await comeBack()
    assert.deepEqual(await Promise.all([sets, swap]), [false, false])
    await all.settled()
    assert.equal(server.sent.filter(({ init }) => init.method === 'PATCH').length, 1)
    assert.deepEqual(told.filter((message) => message !== ''), [])
    all.drop()
  })
})

describe('몸무게', () => {
  /** 기록 화면의 `profileLine`과 같은 줄 */
  const line = () => {
    let tail: Promise<unknown> = Promise.resolve()
    const save = (bodyWeightKg: number) => request('/users/me', { method: 'PATCH', body: { bodyWeightKg } })
    return (value: number) => (tail = tail.then(boundToLogin(() => save(value))).catch((err: unknown) => err))
  }

  test('앞의 것을 기다리던 몸무게는 다음 로그인의 것이 되지 않는다', async () => {
    const weigh = line()
    server.answers = [later().answer]
    void weigh(70)
    const last = weigh(75)
    await tick()
    await comeBack()
    await last
    assert.deepEqual(bodies(), [{ bodyWeightKg: 70 }])
  })

  test('앞의 것이 만료됐다 이어지면 뒤의 것도 순서대로 나간다', async () => {
    const weigh = line()
    const ok = json({ ok: true })
    server.answers = [refused(401, 'TOKEN_EXPIRED'), json({ accessToken: tokenOf(A, 'new') }), ok, ok]
    void weigh(70)
    await weigh(75)
    assert.deepEqual(server.paths(), ['/users/me', '/auth/refresh', '/users/me', '/users/me'])
    assert.deepEqual(bodies().at(-1), { bodyWeightKg: 75 })
  })
})
