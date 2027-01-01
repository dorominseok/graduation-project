import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { atMost, HOLD_LIMIT_MS, inTurn, WAIT_LIMIT_MS } from './cookieTurn.ts'
import { tick } from '../testing/fakeServer.ts'

const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
/** 이 브라우저의 잠금을 바꾼다. 말하지 않으면 잠금이 없다 */
const setLocks = (locks?: unknown) => Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true })
/** 표준대로 움직이는 잠금 — 모든 탭이 이 하나를 함께 쓴다. 차례대로 주고, 기다리다 신호가 오면 그만둔다 */
function fakeLocks() {
  let tail: Promise<unknown> = Promise.resolve()
  const names: string[] = []
  return {
    names,
    request(name: string, { signal }: { signal: AbortSignal }, work: () => Promise<unknown>) {
      names.push(name)
      const before = tail
      const turn = new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
        void before.then(() => (signal.aborted ? undefined : work().then(resolve, reject)))
      })
      tail = turn.catch(() => undefined)
      return turn
    },
  }
}
/** 답을 시험이 준다 */
function pending<T>() {
  let give!: (value: T) => void
  const answer = new Promise<T>((resolve) => {
    give = resolve
  })
  return { answer, give }
}
const pass = async (ms: number) => {
  mock.timers.tick(ms)
  await tick()
}

afterEach(() => {
  mock.timers.reset()
  if (real) Object.defineProperty(globalThis, 'navigator', real)
})

describe('쿠키를 바꾸는 차례', () => {
  test('한 번에 하나씩 보낸다', async () => {
    const locks = fakeLocks()
    setLocks(locks)
    const first = pending<string>()
    const sent: string[] = []
    const send = (name: string, answer: Promise<string>) => () => {
      sent.push(name)
      return answer
    }
    const [one, two] = [inTurn(send('로그아웃', first.answer)), inTurn(send('로그인', Promise.resolve('B')))]
    await tick()
    assert.deepEqual(sent, ['로그아웃'])
    first.give('A')
    assert.deepEqual(await Promise.all([one, two]), ['A', 'B'])
    assert.deepEqual(sent, ['로그아웃', '로그인'])
    assert.equal(new Set(locks.names).size, 1)
  })

  test('앞의 것이 실패해도 차례가 넘어가고, 실패는 그대로 올린다', async () => {
    setLocks(fakeLocks())
    const failed = new Error('거절')
    const [one, two] = await Promise.allSettled([inTurn(() => Promise.reject(failed)), inTurn(() => Promise.resolve('B'))])
    assert.deepEqual([one.status, two.status], ['rejected', 'fulfilled'])
    assert.equal((one as PromiseRejectedResult).reason, failed)
  })

  test('답이 오지 않아도 정한 시간 뒤에는 차례를 넘긴다. 그 답이 오면 받는다', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    setLocks(fakeLocks())
    const stuck = pending<string>()
    const sent: string[] = []
    const one = inTurn(() => (sent.push('막힌 것'), stuck.answer))
    const two = inTurn(() => (sent.push('다음'), Promise.resolve('B')))
    await tick()
    await pass(HOLD_LIMIT_MS - 1)
    assert.deepEqual(sent, ['막힌 것'])
    await pass(1)
    assert.deepEqual(sent, ['막힌 것', '다음'])
    assert.equal(await two, 'B')
    stuck.give('A')
    assert.equal(await one, 'A')
  })

  test('차례가 오지 않으면 그냥 보낸다. 늦게 차례가 와도 또 보내지 않는다', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    const other = pending<void>()
    const locks = fakeLocks()
    setLocks(locks)
    void locks.request('balancefit-login', { signal: new AbortController().signal }, () => other.answer)
    let sent = 0
    const mine = inTurn(() => Promise.resolve(++sent))
    await tick()
    await pass(WAIT_LIMIT_MS - 1)
    assert.equal(sent, 0)
    await pass(1)
    assert.equal(await mine, 1)
    other.give()
    await tick()
    assert.equal(sent, 1)
  })

  test('잠금이 없거나 쓸 수 없는 브라우저에서도 한 번 보낸다', async () => {
    const blocked = { request: () => Promise.reject(new DOMException('막혔다', 'SecurityError')) }
    for (const locks of [undefined, blocked]) {
      setLocks(locks)
      let sent = 0
      assert.equal(await inTurn(() => Promise.resolve(++sent)), 1)
      assert.equal(sent, 1)
    }
  })

  test('보낸 것이 실패하면 잠금을 못 쓴 것으로 알고 또 보내지 않는다', async () => {
    setLocks(fakeLocks())
    let sent = 0
    await assert.rejects(inTurn(() => (sent++, Promise.reject(new Error('거절')))))
    assert.equal(sent, 1)
  })
})

test('정한 시간까지만 기다린다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  await atMost(1_000, Promise.resolve())
  await atMost(1_000, Promise.reject(new Error('실패')))
  let isOver = false
  const wait = atMost(1_000, new Promise(() => undefined)).then(() => (isOver = true))
  await pass(999)
  assert.ok(!isOver)
  await pass(1)
  await wait
})
