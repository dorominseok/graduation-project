import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { fakeWin } from './fakeWin.ts'
import { serverIsLate, watchDay } from './today.ts'

const at = (year: number, month: number, day: number, hour = 0, minute = 0, second = 0) =>
  new Date(year, month - 1, day, hour, minute, second).getTime()
const HOUR = 3_600_000

afterEach(() => mock.timers.reset())

/** now에 연 화면. 알려 준 날짜를 모은다 */
function open(now: number) {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now })
  const screen = fakeWin()
  const days: string[] = []
  const stop = watchDay(screen.win, (day) => days.push(day))
  /** 바뀐 것만 — 화면은 같은 날짜면 다시 그리지 않는다 */
  const changes = () => days.filter((day, i) => day !== days[i - 1])
  return { ...screen, days, changes, stop }
}

describe('날이 바뀌었는지', () => {
  test('켜 둔 채 자정을 넘기면 1분 안에', () => {
    const { changes } = open(at(2026, 12, 27, 23, 59, 30))
    mock.timers.tick(29_000)
    assert.deepEqual(changes(), ['2026-12-27'])
    mock.timers.tick(31_000)
    assert.deepEqual(changes(), ['2026-12-27', '2026-12-28'])
  })

  test('주·월·연 경계와 윤년', () => {
    const cases: [number, string][] = [
      [at(2027, 1, 31, 23, 59, 30), '2027-02-01'],
      [at(2027, 2, 28, 23, 59, 30), '2027-03-01'],
      [at(2028, 2, 28, 23, 59, 30), '2028-02-29'],
      [at(2028, 2, 29, 23, 59, 30), '2028-03-01'],
      [at(2027, 4, 30, 23, 59, 30), '2027-05-01'],
      [at(2026, 12, 31, 23, 59, 30), '2027-01-01'],
      [at(2028, 12, 31, 23, 59, 30), '2029-01-01'],
    ]
    for (const [now, next] of cases) {
      const { changes, stop } = open(now)
      mock.timers.tick(60_000)
      assert.equal(changes().at(-1), next)
      assert.equal(changes().length, 2)
      stop()
      mock.timers.reset()
    }
  })

  test('12시간을 켜 둬도 같은 날이면 바뀌지 않는다', () => {
    const { changes } = open(at(2026, 12, 27, 9))
    mock.timers.tick(12 * HOUR)
    assert.deepEqual(changes(), ['2026-12-27'])
  })

  test('뒤에 있는 동안에는 멈추고, 돌아오면 바로 지금 날짜 하나만', () => {
    const { days, changes, hide, show } = open(at(2026, 12, 27, 21))
    hide()
    const before = days.length
    mock.timers.tick(7 * 24 * HOUR)
    assert.equal(days.length, before)
    show()
    assert.deepEqual(changes(), ['2026-12-27', '2027-01-03'])
  })

  test('같은 날 돌아오기를 되풀이하거나 이벤트가 겹쳐도 그대로다', () => {
    const { days, changes, hide, show } = open(at(2026, 12, 27, 21))
    for (let i = 0; i < 10; i++) {
      hide()
      show()
      show()
    }
    assert.deepEqual(changes(), ['2026-12-27'])
    // 타이머가 겹쳐 쌓이지 않는다
    const before = days.length
    mock.timers.tick(60_000)
    assert.equal(days.length, before + 1)
  })

  test('그만두면 타이머도 듣는 것도 남지 않는다', () => {
    const { days, listening, show, stop } = open(at(2026, 12, 27, 23, 59, 30))
    stop()
    const before = days.length
    mock.timers.tick(120_000)
    show()
    assert.equal(days.length, before)
    assert.deepEqual(listening, { page: 0, net: 0 })
  })
})

describe('서버가 아직 전날인지', () => {
  const kst = (time: string) => Date.parse(`${time}+09:00`)

  test('자정 직후 몇 초 늦은 서버의 어제 답', () => {
    for (const second of ['00', '01', '02', '05']) {
      assert.equal(serverIsLate('2026-12-27', kst(`2026-12-28T00:00:${second}`)), true)
    }
    assert.equal(serverIsLate('2026-12-27', kst('2026-12-28T00:04:59')), true)
  })

  test('시계가 같거나 서버가 빠르면 아니다', () => {
    assert.equal(serverIsLate('2026-12-28', kst('2026-12-28T00:00:01')), false)
    assert.equal(serverIsLate('2026-12-28', kst('2026-12-27T23:59:55')), false)
  })

  test('자정 직전에 보낸 요청의 답은 늦게 와도 맞는 답이다', () => {
    assert.equal(serverIsLate('2026-12-27', kst('2026-12-27T23:59:59')), false)
  })

  test('기기 날짜가 하루 앞서 있으면 시계 차이가 아니다', () => {
    assert.equal(serverIsLate('2026-12-26', kst('2026-12-28T00:01:00')), false)
    assert.equal(serverIsLate('2026-12-27', kst('2026-12-28T00:05:00')), false)
    assert.equal(serverIsLate('2026-12-27', kst('2026-12-28T09:00:00')), false)
  })

  test('해외의 자정에는 서버 날짜와 달라도 정상이다', () => {
    const zone = process.env.TZ
    try {
      // 한국은 12/28 17시
      process.env.TZ = 'America/Los_Angeles'
      assert.equal(serverIsLate('2026-12-28', at(2026, 12, 28, 0, 0, 1)), false)
      // 한국은 12/27 22시
      process.env.TZ = 'Australia/Sydney'
      assert.equal(new Date(at(2026, 12, 28)).toISOString(), '2026-12-27T13:00:00.000Z')
      assert.equal(serverIsLate('2026-12-27', at(2026, 12, 28, 0, 0, 1)), false)
    } finally {
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    }
  })
})
