import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { fakeWin } from './fakeWin.ts'
import { keepTrying } from './keepTrying.ts'

const DAY = '2026-12-28'
const MINUTE = 60_000

afterEach(() => mock.timers.reset())

type Answer = 'ok' | 'late' | 'down' | 'refused' | Promise<'ok' | 'late'>

/** 월요일 0시에 받기 시작한 화면. 답은 앞에서부터 하나씩, 떨어지면 마지막 것을 되풀이한다 */
async function start(answers: Answer[]) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date(2026, 11, 28).getTime() })
  const screen = fakeWin()
  const log = { sent: 0, done: [] as string[], told: 0, silent: 0 }
  const stop = keepTrying(screen.win, {
    day: DAY,
    load: async () => {
      const answer = await answers[Math.min(log.sent++, answers.length - 1)]
      if (answer === 'down' || answer === 'refused') throw new Error(answer)
      return answer
    },
    isLate: (data) => data === 'late',
    done: (data) => log.done.push(data),
    failed: (_err, silent) => (silent ? log.silent++ : log.told++),
    retryAfter: (err) => (err as Error).message === 'down',
  })
  await settle()
  return { ...screen, log, stop }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))
async function pass(ms: number) {
  mock.timers.tick(ms)
  await settle()
}

describe('받을 때까지', () => {
  test('받으면 끝이다. 돌아오거나 다시 연결돼도 더 보내지 않는다', async () => {
    const { log, hide, show, connect } = await start(['ok'])
    for (let i = 0; i < 10; i++) {
      hide()
      show()
      connect()
    }
    await pass(12 * 60 * MINUTE)
    assert.deepEqual(log, { sent: 1, done: ['ok'], told: 0, silent: 0 })
  })

  test('서버가 잠시 실패하면 스스로 다시 받는다. 알림은 처음 한 번', async () => {
    const { log } = await start(['down', 'down', 'ok'])
    await pass(10_000)
    assert.equal(log.sent, 2)
    await pass(MINUTE)
    assert.deepEqual(log, { sent: 3, done: ['ok'], told: 1, silent: 1 })
    await pass(60 * MINUTE)
    assert.equal(log.sent, 3)
  })

  test('계속 실패하면 세 번 더 해 보고 멈춘다. 돌아오면 그때 한 번', async () => {
    const { log, hide, show } = await start(['down'])
    for (let i = 0; i < 120; i++) await pass(MINUTE)
    assert.equal(log.sent, 4)
    hide()
    show()
    show()
    await settle()
    assert.equal(log.sent, 5)
    await pass(60 * MINUTE)
    assert.equal(log.sent, 5)
    assert.deepEqual(log.done, [])
  })

  test('다시 해도 소용없는 실패는 되풀이하지 않는다', async () => {
    const { log, hide, show } = await start(['refused'])
    await pass(60 * MINUTE)
    hide()
    show()
    assert.equal(log.sent, 1)
  })

  test('연결이 끊겼거나 뒤에 있는 동안에는 보내지 않고, 돌아오면 바로 한 번', async () => {
    const { log, disconnect, connect } = await start(['down', 'ok'])
    disconnect()
    await pass(60 * MINUTE)
    assert.equal(log.sent, 1)
    connect()
    await settle()
    assert.deepEqual(log.done, ['ok'])
    mock.timers.reset()

    const back = await start(['down', 'ok'])
    back.hide()
    await pass(60 * MINUTE)
    assert.equal(back.log.sent, 1)
    back.show()
    await settle()
    assert.equal(back.log.sent, 2)
  })

  test('서버가 아직 전날이면 받은 것을 보이고, 날이 바뀐 뒤 다시 받는다', async () => {
    const { log } = await start(['late', 'ok'])
    assert.deepEqual(log.done, ['late'])
    await pass(10_000)
    await pass(60 * MINUTE)
    assert.deepEqual(log, { sent: 2, done: ['late', 'ok'], told: 0, silent: 0 })
  })

  test('서버가 끝내 전날이어도 세 번 뒤에는 멈춘다', async () => {
    const { log } = await start(['late'])
    for (let i = 0; i < 120; i++) await pass(MINUTE)
    assert.equal(log.sent, 4)
  })
})

describe('그만두면', () => {
  test('뒤늦게 온 답을 버리고, 예약한 것도 보내지 않는다', async () => {
    let answer: (value: 'ok') => void = () => undefined
    const slow = await start([new Promise<'ok'>((resolve) => (answer = resolve))])
    slow.stop()
    answer('ok')
    await settle()
    assert.deepEqual(slow.log.done, [])
    mock.timers.reset()

    const waiting = await start(['down'])
    waiting.stop()
    waiting.show()
    waiting.connect()
    await pass(60 * MINUTE)
    assert.equal(waiting.log.sent, 1)
    assert.deepEqual(waiting.listening, { page: 0, net: 0 })
  })

  test('기다리는 사이 또 날이 바뀌었으면 지난 날 것은 받지 않는다', async () => {
    const { log, hide, show } = await start(['down'])
    hide()
    await pass(24 * 60 * MINUTE)
    show()
    await settle()
    assert.equal(log.sent, 1)
  })
})
