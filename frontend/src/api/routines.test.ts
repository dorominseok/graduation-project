import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { AllRoutineEdits } from '../app/routineEdits.ts'
import { ApiError } from './errors.ts'
import { tokenOf } from '../testing/fakeServer.ts'
import { startLogin } from './login.ts'
import * as routineApi from './routines.ts'

/**
 * 실제 API 클라이언트와 고치는 줄을 함께 돌리고, 답만 시험이 정한다. 서버는 {@code db}이고 답과 따로 논다 — 저장되고 답만 이상할 수도,
 * 저장되지 않았는데 200이 올 수도 있다
 */
const ID = 1
const BENCH = 11
const SQUAT = 12
const realFetch = globalThis.fetch

let db: Map<number, { exerciseId: number; plannedSets: number; removed: boolean }>
let sent: string[]
let bodies: string[]
/** 고치는 요청의 답. 순서대로 쓰고, 다 쓰면 제대로 답한다 */
let answers: { save: boolean; answer: () => Response }[]
let all: AllRoutineEdits

const routine = () => ({ id: ID, routineDate: '2026-12-28', items: [...db].map(([id, item]) => ({ id, ...item })) })
const body = (text: string | null, status = 200) => () => new Response(text, { status })
/** 머리만 오고 본문은 오다가 끊긴다 */
const cut = () =>
  new Response(
    new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('{"id":1,"it'))
        stream.error(new TypeError('network error'))
      },
    }),
  )

beforeEach(() => {
  startLogin(tokenOf(1))
  sent = []
  bodies = []
  answers = []
  all = new AllRoutineEdits(routineApi)
  db = new Map([
    [BENCH, { exerciseId: 100, plannedSets: 3, removed: false }],
    [SQUAT, { exerciseId: 200, plannedSets: 3, removed: false }],
  ])
  globalThis.fetch = (async (path: string, { method = 'GET', body: raw }: RequestInit) => {
    sent.push(`${method} ${path.replace('/api/v1/routines/', '')}`)
    if (method === 'GET') return new Response(JSON.stringify(routine()))
    const { save, answer } = answers.shift() ?? { save: true, answer: () => new Response(JSON.stringify(routine())) }
    const item = db.get(Number(/items\/(\d+)/.exec(path)![1]))!
    const { exerciseId = item.exerciseId, plannedSets = item.plannedSets } = raw ? JSON.parse(String(raw)) : {}
    if (save) Object.assign(item, method === 'DELETE' ? { removed: true } : { exerciseId, plannedSets })
    if (raw) bodies.push(String(raw))
    return answer()
  }) as typeof fetch
})
afterEach(() => {
  // 나중에 한 번 더 읽으려고 걸어 둔 것까지 버린다
  all.drop()
  globalThis.fetch = realFetch
})

async function opened() {
  const edits = all.of(ID)
  const seen = { exercises: [] as number[], told: [] as string[] }
  edits.watch({
    show: ({ items }) => (seen.exercises = items.filter((it) => !it.removed).map((it) => it.exerciseId)),
    tell: (message) => seen.told.push(message),
  })
  await edits.refresh()
  sent = []
  return { edits, seen }
}

/** 200이지만 루틴이 아닌 답 */
const BROKEN: [string, () => Response][] = [
  ['빈 본문', body('')],
  ['공백', body(' \n ')],
  ['null', body('null')],
  ['잘못된 JSON', body('{"id":1,')],
  ['본문이 끊김', cut],
  ['항목이 없음', body(JSON.stringify({ id: ID, routineDate: '2026-12-28' }))],
  ['항목의 종목이 없음', body(JSON.stringify({ id: ID, routineDate: '2026-12-28', items: [{ id: BENCH, plannedSets: 3, removed: false }] }))],
  ['다른 루틴', body(JSON.stringify({ id: 2, routineDate: '2026-12-28', items: [] }))],
  ['오류 모양의 200', body(JSON.stringify({ status: 500, code: 'INTERNAL_ERROR', message: '오류' }))],
  ['본문 없는 204', body(null, 204)],
]

describe('루틴을 고친 답이 루틴이 아닐 때', () => {
  for (const [name, answer] of BROKEN) {
    test(`${name} — 저장됐으면 읽어서 맞추고 조용히 끝낸다`, async () => {
      const { edits, seen } = await opened()
      answers = [{ save: true, answer }]
      assert.equal(await edits.swap(BENCH, 101), true)
      await edits.settled()
      assert.deepEqual(sent, ['PATCH 1/items/11', 'GET 1'])
      assert.deepEqual(seen, { exercises: [101, 200], told: [] })
    })

    test(`${name} — 저장되지 않았으면 저장됐다고 하지 않고 알린다`, async () => {
      const { edits, seen } = await opened()
      answers = [{ save: false, answer }]
      assert.equal(await edits.remove(BENCH, 100), false)
      await edits.settled()
      assert.deepEqual(sent, ['DELETE 1/items/11?expectedExerciseId=100', 'GET 1'])
      assert.deepEqual([seen.exercises, seen.told.length], [[100, 200], 1])
    })

    test(`${name} — 뒤에 기다리던 것은 차례대로 나간다`, async () => {
      const { edits, seen } = await opened()
      answers = [{ save: false, answer }]
      const done = await Promise.all([edits.swap(BENCH, 101), edits.changeSets(SQUAT, 5), edits.remove(BENCH, 100)])
      await edits.settled()
      assert.deepEqual(sent, ['PATCH 1/items/11', 'PATCH 1/items/12', 'DELETE 1/items/11?expectedExerciseId=100'])
      assert.deepEqual([done[1], done[2], edits.idle], [true, true, true])
      assert.deepEqual([db.get(SQUAT)?.plannedSets, db.get(BENCH)?.removed, seen.exercises], [5, true, [200]])
    })
  }

  test('제대로 된 루틴인데 고친 것이 들어 있지 않으면 저장됐다고 하지 않는다', async () => {
    const { edits, seen } = await opened()
    const old = JSON.stringify(routine())
    answers = [{ save: false, answer: body(old) }]
    assert.equal(await edits.swap(BENCH, 101), false)
    assert.deepEqual(sent, ['PATCH 1/items/11', 'GET 1'])
    assert.deepEqual([seen.exercises, seen.told.length], [[100, 200], 1])
  })

  test('제대로 된 답이면 다시 읽지 않는다', async () => {
    const { edits, seen } = await opened()
    assert.equal(await edits.swap(BENCH, 101), true)
    assert.deepEqual([sent, seen.told], [['PATCH 1/items/11'], []])
  })
})

describe('고칠 때 보던 값', () => {
  test('서버가 읽는 이름으로 함께 보낸다', async () => {
    const { edits } = await opened()
    await edits.changeSets(BENCH, 5)
    await edits.swap(BENCH, 101)
    await edits.remove(BENCH, 101)
    assert.deepEqual(bodies.map((it) => JSON.parse(it)), [
      { plannedSets: 5, expectedExerciseIds: [100], expectedPlannedSets: [3] },
      { exerciseId: 101, expectedExerciseIds: [100] },
    ])
    assert.equal(sent.at(-1), 'DELETE 1/items/11?expectedExerciseId=101')
  })

  test('그사이 바뀌었다는 409는 다시 읽어 맞추고, 보낸 것을 다시 보내지 않는다', async () => {
    const { edits, seen } = await opened()
    const conflict = { status: 409, code: 'ROUTINE_ITEM_CHANGED', message: '그사이 종목이 바뀌어 루틴에서 빼지 않았어요.' }
    answers = [{ save: false, answer: body(JSON.stringify(conflict), 409) }]
    const removed = edits.remove(BENCH, 100)
    db.get(BENCH)!.exerciseId = 150
    assert.equal(await removed, false)
    await edits.settled()
    assert.deepEqual(sent, ['DELETE 1/items/11?expectedExerciseId=100', 'GET 1'])
    assert.deepEqual(seen, { exercises: [150, 200], told: ['그사이 종목이 바뀌어 루틴에서 빼지 않았어요'] })
  })
})

describe('루틴 API의 빈 답', () => {
  const unread = (err: unknown) => err instanceof ApiError && err.status === 0
  const reply = (answer: () => Response) => void (globalThis.fetch = (async () => answer()) as typeof fetch)

  test('만들기 · 만족도도 루틴이 오지 않으면 실패다', async () => {
    reply(body(''))
    await assert.rejects(routineApi.createToday(), unread)
    await assert.rejects(routineApi.sendFeedback(ID, { skipped: true }), unread)
    await assert.rejects(routineApi.get(ID), unread)
  })

  test('아직 없는 것이 정상인 조회의 204는 그대로 null이다', async () => {
    reply(body(null, 204))
    assert.equal(await routineApi.getToday(), null)
    assert.equal(await routineApi.getFeedbackPending(), null)
  })
})
