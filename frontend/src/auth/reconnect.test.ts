import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { fakeWin } from '../app/fakeWin.ts'
import { keepReconnecting, MAX_TRIES, MIN_GAP_MS, RETRY_MS, SHOW_MS } from './reconnect.ts'
import type { Reconnecting } from './reconnect.ts'

const settle = () => new Promise((resolve) => setImmediate(resolve))
const pass = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) {
    mock.timers.tick(Math.min(100, left))
    await settle()
  }
}
beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }))
afterEach(() => mock.timers.reset())

/** 서버에 닿지 못한 화면. {@code answer}를 적으면 그때까지 답이 오지 않는다 */
function start() {
  const screen = fakeWin()
  const log = { asked: 0, now: undefined as Reconnecting | undefined, answer: null as Promise<void> | null }
  const job = keepReconnecting(
    screen.win,
    async () => {
      log.asked++
      await log.answer
      throw new Error('닿지 못했다')
    },
    (now) => (log.now = now),
  )
  return { ...screen, ...job, log }
}

describe('서버에 닿을 때까지', () => {
  test('5초마다 열두 번 해 보고 멈춘다. 멈추면 눌러야 한다고 알린다', async () => {
    const { log } = start()
    await pass(RETRY_MS - 100)
    assert.equal(log.asked, 0)
    await pass(100)
    assert.deepEqual([log.asked, log.now], [1, { isTrying: false, isAutomatic: true, isOffline: false }])
    await pass(RETRY_MS * (MAX_TRIES - 1))
    assert.deepEqual([log.asked, log.now?.isAutomatic], [MAX_TRIES, false])
    await pass(10 * 60_000)
    assert.equal(log.asked, MAX_TRIES)
  })

  test('누르면 바로 해 보고 다시 열두 번을 센다', async () => {
    const { log, press } = start()
    await pass(RETRY_MS * MAX_TRIES)
    press()
    await settle()
    assert.deepEqual([log.asked, log.now], [MAX_TRIES + 1, { isTrying: true, isAutomatic: true, isOffline: false }])
    await pass(10 * 60_000)
    assert.deepEqual([log.asked, log.now?.isAutomatic], [MAX_TRIES * 2 + 1, false])
  })

  test('바로 실패해도 눌린 것이 잠깐 보인다. 그동안 더 눌러도 한 번이다', async () => {
    const { log, press } = start()
    press()
    press()
    await pass(SHOW_MS - 100)
    press()
    assert.deepEqual([log.asked, log.now?.isTrying], [1, true])
    await pass(100)
    assert.deepEqual([log.asked, log.now?.isTrying], [1, false])
  })

  test('묻는 중에 누르거나 돌아와도 하나 더 묻지 않는다. 누른 것은 그 답까지 보인다', async () => {
    const { log, press, hide, show, connect } = start()
    let give!: () => void
    log.answer = new Promise((resolve) => (give = resolve))
    await pass(RETRY_MS)
    press()
    hide()
    show()
    connect()
    await pass(RETRY_MS * 3)
    assert.deepEqual([log.asked, log.now?.isTrying], [1, true])
    give()
    await settle()
    assert.deepEqual([log.asked, log.now?.isTrying], [1, false])
    // 그 답이 실패면 다시 5초를 센다
    await pass(RETRY_MS - 100)
    assert.equal(log.asked, 1)
    await pass(100)
    assert.equal(log.asked, 2)
  })

  test('뒤에 있으면 묻지 않고, 돌아오면 바로 묻는다', async () => {
    const { log, hide, show } = start()
    hide()
    await pass(10 * 60_000)
    assert.equal(log.asked, 0)
    show()
    await pass(100)
    assert.equal(log.asked, 1)
    await pass(RETRY_MS)
    assert.equal(log.asked, 2)
  })

  test('멈춘 뒤에도 돌아오면 다시 열두 번을 센다. 뒤로 가는 것만으로는 그대로다', async () => {
    const { log, hide, show } = start()
    await pass(RETRY_MS * MAX_TRIES)
    hide()
    assert.deepEqual([log.asked, log.now?.isAutomatic], [MAX_TRIES, false])
    show()
    assert.equal(log.now?.isAutomatic, true)
    await pass(10 * 60_000)
    assert.deepEqual([log.asked, log.now?.isAutomatic], [MAX_TRIES * 2, false])
  })

  test('연결이 끊기면 그렇다고 알리고 묻지 않는다. 붙으면 바로 묻는다. 눌러서는 물을 수 있다', async () => {
    const { log, disconnect, connect, press } = start()
    await pass(RETRY_MS * MAX_TRIES)
    disconnect()
    assert.deepEqual(log.now, { isTrying: false, isAutomatic: true, isOffline: true })
    await pass(60_000)
    assert.equal(log.asked, MAX_TRIES)
    press()
    await pass(SHOW_MS)
    assert.equal(log.asked, MAX_TRIES + 1)
    await pass(60_000)
    assert.equal(log.asked, MAX_TRIES + 1)
    connect()
    await pass(100)
    assert.deepEqual([log.asked, log.now], [MAX_TRIES + 2, { isTrying: false, isAutomatic: true, isOffline: false }])
  })

  test('연결이 붙었다 끊겼다 해도 1초에 한 번보다 자주 묻지 않는다', async () => {
    const { log, disconnect, connect } = start()
    for (let i = 0; i < 50; i++) {
      disconnect()
      connect()
      await pass(100)
    }
    assert.ok(log.asked >= 4 && log.asked <= (50 * 100) / MIN_GAP_MS + 1, `${log.asked}번`)
  })

  test('그만두면 더 묻지도 알리지도 않고, 듣던 것을 모두 놓는다', async () => {
    const { log, stop, press, hide, show, connect, listening } = start()
    await pass(RETRY_MS)
    stop()
    log.now = undefined
    hide()
    show()
    connect()
    press()
    await pass(60_000)
    assert.deepEqual([log.asked, log.now, listening], [1, undefined, { page: 0, net: 0 }])
  })

  test('묻는 중에 그만두면 늦은 답은 아무 일도 하지 않는다', async () => {
    const { log, stop, press } = start()
    let give!: () => void
    log.answer = new Promise((resolve) => (give = resolve))
    press()
    await settle()
    stop()
    log.now = undefined
    give()
    await pass(60_000)
    assert.deepEqual([log.asked, log.now], [1, undefined])
  })
})
