import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { EditQueue } from './editQueue.ts'

interface Values {
  weightKg: number
  reps: number
  bodyWeightKg: number | null
}

/**
 * 요청 하나의 결말. ok 저장됨 / refused 서버가 거절 / lost 저장됐는데 응답을 잃음 / dropped 서버에 닿지 못함(화면은 lost와
 * 구별하지 못한다)
 */
type Outcome = 'ok' | 'refused' | 'lost' | 'dropped'

const START: Values = { weightKg: 20, reps: 10, bodyWeightKg: 70 }
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** 가짜 서버와 화면. 화면처럼 먼저 바꾸고 줄에 세운다 */
function rig({ offline = false, reloadMs = 0 } = {}) {
  const queue = new EditQueue<Values>()
  const server = { ...START }
  const screen = { ...START }
  const log: string[] = []
  const edit = (change: Partial<Values>, outcome: Outcome, ms = 1) => {
    const before = { ...screen }
    Object.assign(screen, change)
    return queue.push('set', {
      before,
      change,
      save: async () => {
        await later(ms)
        if (outcome === 'ok' || outcome === 'lost') Object.assign(server, change)
        if (outcome !== 'ok') throw new Error(outcome)
        return { ...server }
      },
      reload: async () => {
        log.push('reload')
        const values = { ...server }
        await later(reloadMs)
        if (offline) throw new Error('offline')
        return values
      },
      show: (values) => Object.assign(screen, values),
      fail: (err) => log.push((err as Error).message),
      isUnsure: (err) => (err as Error).message !== 'refused',
    })
  }
  return { queue, server, screen, log, edit }
}

/** 체중을 잇달아 적은 뒤 화면과 서버 */
async function type(...steps: [number, Outcome][]) {
  const { queue, server, screen, edit } = rig()
  for (const [bodyWeightKg, outcome] of steps) void edit({ bodyWeightKg }, outcome)
  await queue.settled('set')
  return { screen: screen.bodyWeightKg, server: server.bodyWeightKg }
}
const both = (value: number) => ({ screen: value, server: value })

describe('잇달아 고칠 때', () => {
  for (const no of ['refused', 'dropped'] as const) {
    test(`70 → 71 실패 → 72 성공 = 72 (${no})`, async () => assert.deepEqual(await type([71, no], [72, 'ok']), both(72)))
    test(`70 → 71 실패 → 72 실패 = 70 (${no})`, async () => assert.deepEqual(await type([71, no], [72, no]), both(70)))
    test(`70 → 71 성공 → 72 실패 = 71 (${no})`, async () => assert.deepEqual(await type([71, 'ok'], [72, no]), both(71)))
    test(`세 번 이상 — 가운데 실패 (${no})`, async () => {
      assert.deepEqual(await type([71, 'ok'], [72, no], [73, 'ok']), both(73))
      assert.deepEqual(await type([71, 'ok'], [72, no], [73, no]), both(71))
      assert.deepEqual(await type([71, no], [72, 'ok'], [73, no], [74, no]), both(72))
    })
  }

  test('같은 값을 다시 적어도 앞 실패가 되돌리지 않는다 — 71 실패 → 72 성공 → 71 성공', async () => {
    assert.deepEqual(await type([71, 'refused'], [72, 'ok'], [71, 'ok']), both(71))
  })

  test('체중·무게·횟수를 섞어 고쳐도 실패한 칸만 돌아간다', async () => {
    const { queue, server, screen, edit } = rig()
    void edit({ reps: 11 }, 'refused')
    void edit({ weightKg: 25 }, 'ok')
    void edit({ bodyWeightKg: 72 }, 'refused')
    void edit({ weightKg: 30, reps: 12 }, 'refused')
    await queue.settled('set')
    assert.deepEqual(screen, { weightKg: 25, reps: 10, bodyWeightKg: 70 })
    assert.deepEqual(server, screen)
  })

  test('보낸 순서대로 닿는다 — 앞 요청이 느려도', async () => {
    const { queue, server, screen, edit } = rig()
    void edit({ bodyWeightKg: 71 }, 'ok', 20)
    void edit({ bodyWeightKg: 72 }, 'ok', 0)
    await queue.settled('set')
    assert.deepEqual([screen.bodyWeightKg, server.bodyWeightKg], [72, 72])
  })
})

describe('저장됐는지 모를 때', () => {
  test('저장됐는데 응답만 잃었으면 다시 읽어 맞춘다', async () => {
    const { queue, server, screen, log, edit } = rig()
    void edit({ bodyWeightKg: 71 }, 'lost')
    await queue.settled('set')
    assert.deepEqual([screen.bodyWeightKg, server.bodyWeightKg], [71, 71])
    assert.deepEqual(log, ['lost', 'reload'])
  })

  test('뒤 수정이 성공하면 그 답으로 맞춘다 — 되돌려 놓은 횟수가 실은 저장돼 있었다', async () => {
    const { queue, server, screen, log, edit } = rig()
    void edit({ reps: 11 }, 'lost')
    void edit({ weightKg: 25 }, 'ok')
    await queue.settled('set')
    assert.deepEqual(screen, { weightKg: 25, reps: 11, bodyWeightKg: 70 })
    assert.deepEqual(server, screen)
    assert.deepEqual(log, ['lost'])
  })

  test('뒤 수정이 거절당해도 마지막에 다시 읽는다', async () => {
    assert.deepEqual(await type([71, 'lost'], [72, 'refused']), both(71))
  })

  test('서버가 거절한 것은 확실한 실패라 다시 읽지 않는다', async () => {
    const { queue, log, edit } = rig()
    void edit({ bodyWeightKg: 71 }, 'refused')
    await queue.settled('set')
    assert.deepEqual(log, ['refused'])
  })

  test('다시 읽지도 못하면 마지막으로 확인한 값을 보인다', async () => {
    const { queue, screen, edit } = rig({ offline: true })
    void edit({ bodyWeightKg: 71 }, 'ok')
    void edit({ bodyWeightKg: 72 }, 'dropped')
    await queue.settled('set')
    assert.equal(screen.bodyWeightKg, 71)
  })

  test('다시 읽는 사이 고친 칸은 건드리지 않는다', async () => {
    const { queue, server, screen, edit } = rig({ reloadMs: 20 })
    void edit({ bodyWeightKg: 71 }, 'dropped')
    await later(10)
    void edit({ bodyWeightKg: 73 }, 'ok')
    await later(15)
    assert.equal(screen.bodyWeightKg, 73)
    await queue.settled('set')
    assert.deepEqual([screen.bodyWeightKg, server.bodyWeightKg], [73, 73])
  })
})

describe('기다리기', () => {
  test('밀린 수정과 따로 보낸 요청이 모두 끝나야 돌아온다', async () => {
    const { queue, server, edit } = rig()
    let added = false
    void edit({ bodyWeightKg: 72 }, 'ok', 15)
    void queue.track(later(25).then(() => (added = true)))
    await queue.idle(1000)
    assert.deepEqual([server.bodyWeightKg, added], [72, true])
  })

  test('저장이 끝나자마자 이어서 보낸 수정까지 기다린다', async () => {
    const { queue, server, edit } = rig()
    void queue.track(later(10)).then(() => edit({ bodyWeightKg: 72 }, 'ok', 10))
    await queue.idle(1000)
    assert.equal(server.bodyWeightKg, 72)
  })

  test('응답이 오지 않으면 정해 둔 만큼만 기다린다', async () => {
    const { queue, edit } = rig()
    void edit({ bodyWeightKg: 72 }, 'ok', 60)
    const from = Date.now()
    await queue.idle(15)
    assert.ok(Date.now() - from < 50)
    await queue.settled('set')
  })

  test('한도를 주지 않으면 끝까지 기다린다', async () => {
    const { queue, server, edit } = rig()
    void edit({ bodyWeightKg: 72 }, 'ok', 60)
    await queue.idle()
    assert.equal(server.bodyWeightKg, 72)
  })

  test('실패한 요청도 끝난 것이다', async () => {
    const queue = new EditQueue<Values>()
    await assert.rejects(queue.track(Promise.reject(new Error('x'))))
    await queue.idle(1000)
  })
})
