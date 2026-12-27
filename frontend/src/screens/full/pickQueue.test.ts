import assert from 'node:assert/strict'
import { describe, mock, test } from 'node:test'
import { PickQueue } from './pickQueue.ts'
import type { PickScreen } from './pickQueue.ts'

/** 답을 손으로 돌려주는 요청 */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (err: Error) => void
  const promise = new Promise<T>((ok, no) => {
    resolve = ok
    reject = no
  })
  return { promise, resolve, reject }
}
const settle = () => new Promise((resolve) => setImmediate(resolve))

/** 기록 화면의 흉내 — 날을 옮기면 visit이 바뀌고, 그날 기록이 열리면 recordId와 카드가 바뀐다 */
function screenOf(recordId: number | null) {
  const queue = new PickQueue()
  const now: PickScreen = { visit: {}, recordId }
  const cards = new Map<number | null, string[]>()
  const asked: string[] = []
  const answers = new Map<string, ReturnType<typeof deferred<string>>>()
  return {
    now,
    asked,
    leave: () => (now.visit = null),
    /** 옮기기 시작했다. 앞 기록이 아직 보인다 */
    move: () => (now.visit = {}),
    open: (id: number | null) => (now.recordId = id),
    goTo: (id: number) => {
      now.visit = {}
      now.recordId = id
    },
    pick: (name: string) => {
      const answer = deferred<string>()
      answers.set(name, answer)
      void queue.add(
        () => ({ ...now }),
        () => {
          asked.push(name)
          return answer.promise
        },
        (loaded) => cards.set(now.recordId, [...(cards.get(now.recordId) ?? []), loaded]),
      )
    },
    answer: async (name: string) => {
      answers.get(name)!.resolve(name)
      await settle()
    },
    fail: async (name: string) => {
      answers.get(name)!.reject(new Error('시험용'))
      await settle()
    },
    cards: (id: number | null) => cards.get(id) ?? [],
  }
}

const SUN = 27
const SAT = 26

describe('연달아 고른 종목', () => {
  test('답이 늦게 온 순서와 상관없이 고른 순서대로 넣는다', async () => {
    const screen = screenOf(SUN)
    for (const name of ['가', '나', '다']) screen.pick(name)
    for (const name of ['다', '나', '가']) await screen.answer(name)
    assert.deepEqual(screen.cards(SUN), ['가', '나', '다'])
  })

  test('기다리는 사이 다른 날로 옮기면 하나도 넣지 않는다 — 차례를 기다리던 것도', async () => {
    const screen = screenOf(SUN)
    for (const name of ['가', '나', '다']) screen.pick(name)
    await settle()
    screen.goTo(SAT)
    for (const name of ['가', '나', '다']) await screen.answer(name)
    assert.deepEqual([screen.cards(SAT), screen.cards(SUN)], [[], []])
    // 넣지 않을 종목의 직전 기록은 읽지도 않는다
    assert.deepEqual(screen.asked, ['가'])
  })

  test('옮긴 날에서 새로 고른 것은 그날에 넣는다', async () => {
    const screen = screenOf(SUN)
    screen.pick('가')
    screen.pick('나')
    screen.goTo(SAT)
    screen.pick('다')
    for (const name of ['가', '나', '다']) await screen.answer(name)
    assert.deepEqual([screen.cards(SAT), screen.cards(SUN)], [['다'], []])
  })

  test('하나가 실패해도 다음 것을 넣는다. 옮긴 뒤라면 실패한 다음 것도 넣지 않는다', async () => {
    const log = mock.method(console, 'error', () => undefined)
    const here = screenOf(SUN)
    here.pick('가')
    here.pick('나')
    await here.fail('가')
    await here.answer('나')
    assert.deepEqual(here.cards(SUN), ['나'])

    const moved = screenOf(SUN)
    moved.pick('가')
    moved.pick('나')
    await settle()
    moved.goTo(SAT)
    await moved.fail('가')
    await moved.answer('나')
    assert.deepEqual(moved.cards(SAT), [])
    assert.equal(log.mock.callCount(), 2)
    log.mock.restore()
  })

  test('들렀다 돌아왔으면 같은 기록이라 넣는다', async () => {
    const screen = screenOf(SUN)
    screen.pick('가')
    screen.pick('나')
    screen.goTo(SAT)
    screen.goTo(SUN)
    await screen.answer('가')
    await screen.answer('나')
    assert.deepEqual([screen.cards(SUN), screen.cards(SAT)], [['가', '나'], []])
  })

  test('옮기는 중이거나 옮기지 못해 그 기록이 아직 보이면 거기에 넣는다', async () => {
    const screen = screenOf(SUN)
    screen.pick('가')
    screen.pick('나')
    screen.move()
    await screen.answer('가')
    await screen.answer('나')
    assert.deepEqual(screen.cards(SUN), ['가', '나'])
  })

  test('화면을 떠났으면 넣지 않는다', async () => {
    const screen = screenOf(SUN)
    screen.pick('가')
    screen.pick('나')
    await settle()
    screen.leave()
    await screen.answer('가')
    await screen.answer('나')
    assert.deepEqual([screen.cards(SUN), screen.asked], [[], ['가']])
  })

  test('기록을 열지 못한 채 골랐으면 옮기지 않은 동안만 — 그사이 열리면 그 기록에', async () => {
    const here = screenOf(null)
    here.pick('가')
    here.pick('나')
    here.open(SUN)
    await here.answer('가')
    await here.answer('나')
    assert.deepEqual(here.cards(SUN), ['가', '나'])

    const moved = screenOf(null)
    moved.pick('가')
    moved.pick('나')
    moved.move()
    await moved.answer('가')
    moved.open(SAT)
    await moved.answer('나')
    assert.deepEqual([moved.cards(null), moved.cards(SAT)], [[], []])
  })
})
