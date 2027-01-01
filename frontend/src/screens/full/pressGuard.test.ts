import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { PressGuard } from './pressGuard.ts'

/** 카드의 RIR 줄 */
const CHIPS = { left: 12, right: 378, top: 600, bottom: 650 }
const ON_CHIP = { x: 200, y: 620 }
const ON_LIST = { x: 200, y: 300 }

/** 누르고 뗀 것을 받는지. 사이에 {@code between}이 일어난다 */
function tap(guard: PressGuard, from: string | null, to: string | null, at = ON_CHIP, now = 10_000, between = () => {}) {
  guard.down(from, at, now)
  between()
  return guard.takes(to, false)
}

describe('누르는 사이 뜻이 바뀐 자리', () => {
  test('뜻이 그대로면 받는다 — 얼마나 오래 눌렀는지는 상관없다', () => {
    const guard = new PressGuard()
    assert.equal(tap(guard, 'rir-10', 'rir-10'), true)
    assert.equal(tap(guard, null, null, ON_LIST), true)
    assert.equal(tap(guard, 'rest', 'rest'), true)
  })

  test('적을 세트가 바뀌었거나, 저장하는 동안 잠겨 있다 풀렸거나, 휴식이 끝났으면 받지 않는다', () => {
    const guard = new PressGuard()
    for (const [from, to] of [['rir-10', 'rir-11'], ['locked', 'rir-11'], ['rir-10', 'locked'], ['rest', 'done']]) {
      assert.equal(tap(guard, from, to), false, `${from} → ${to}`)
    }
  })

  test('손가락 밑에서 카드가 닫혀 세트 줄이 드러났거나, 줄 위에 카드가 떴으면 받지 않는다', () => {
    const guard = new PressGuard()
    assert.equal(tap(guard, 'rir-10', null), false)
    assert.equal(tap(guard, null, 'rir-10'), false)
  })

  test('350ms보다 오래 눌러도 같다', () => {
    const guard = new PressGuard()
    const change = () => guard.changed([CHIPS], [], 10_100)
    assert.equal(tap(guard, 'rir-10', 'rir-11', ON_CHIP, 10_000, change), false)
    // 다음 탭은 새로 누른 것이다
    assert.equal(tap(guard, 'rir-11', 'rir-11', ON_CHIP, 15_000), true)
  })

  test('누르던 자리의 뜻이 그대로면, 그 사이 다른 자리가 바뀌어도 받는다', () => {
    const guard = new PressGuard()
    assert.equal(tap(guard, null, null, ON_LIST, 10_000, () => guard.changed([CHIPS], [], 10_050)), true)
    assert.equal(tap(guard, 'rest', 'rest', { x: 200, y: 680 }, 11_000, () => guard.changed([CHIPS], [], 11_050)), true)
  })
})

describe('방금 뜻이 바뀐 자리', () => {
  test('잠깐은 새로 누르는 것을 받지 않는다. 그 자리만이다', () => {
    const guard = new PressGuard()
    guard.changed([CHIPS], [], 10_000)
    // 위 · 아래 · 옆
    assert.equal(tap(guard, null, null, ON_LIST, 10_200), true)
    assert.equal(tap(guard, 'rest', 'rest', { x: 200, y: 680 }, 10_200), true)
    for (const x of [6, 384]) assert.equal(tap(guard, null, null, { x, y: 620 }, 10_200), true, String(x))
    assert.equal(tap(guard, 'rir-11', 'rir-11', ON_CHIP, 10_350), true)
    guard.changed([CHIPS], [], 20_000)
    assert.equal(tap(guard, 'rir-11', 'rir-11', ON_CHIP, 20_349), false)
  })

  test('쉬지 않고 이어 누르면 그 연타가 멎을 때까지 막는다', () => {
    const guard = new PressGuard()
    guard.changed([CHIPS], [], 10_000)
    for (const now of [10_200, 10_450, 10_700]) assert.equal(tap(guard, null, null, ON_CHIP, now), false, String(now))
    assert.equal(tap(guard, null, null, ON_LIST, 10_900), true)
    assert.equal(tap(guard, null, null, ON_CHIP, 11_100), true)
  })

  test('손가락은 그 밖에 닿았어도, 브라우저가 가까운 버튼으로 옮겨 누른 것이 새로 생긴 뜻이면 받지 않는다', () => {
    const guard = new PressGuard()
    guard.changed([], ['rir-11'], 10_000)
    assert.equal(tap(guard, 'rir-11', 'rir-11', ON_LIST, 10_200), false)
    // 같은 카드 안이라도 뜻이 그대로인 타이머 줄은 눌린다
    assert.equal(tap(guard, 'rest', 'rest', ON_LIST, 10_200), true)
    assert.equal(tap(guard, 'rir-11', 'rir-11', ON_LIST, 10_600), true)
  })

  test('닫히며 드러난 자리의 세트 줄도 잠깐은 완료되지 않는다', () => {
    const guard = new PressGuard()
    guard.changed([CHIPS], [], 10_000)
    assert.equal(tap(guard, null, null, ON_CHIP, 10_100), false)
    assert.equal(tap(guard, null, null, ON_CHIP, 10_500), true)
  })

  test('잇달아 바뀌면 둘 다 막고, 지난 것은 다시 막지 않는다', () => {
    const guard = new PressGuard()
    const row = { ...CHIPS, top: 660, bottom: 710 }
    guard.changed([CHIPS], [], 10_000)
    guard.changed([row], [], 10_200)
    assert.equal(tap(guard, 'a', 'a', ON_CHIP, 10_300), false)
    assert.equal(tap(guard, 'a', 'a', { x: 200, y: 680 }, 10_300), false)
    guard.changed([row], [], 20_000)
    assert.equal(tap(guard, 'a', 'a', ON_CHIP, 20_100), true)
  })

  test('바뀐 자리가 없으면 막던 시간을 늘리지 않는다', () => {
    const guard = new PressGuard()
    guard.changed([CHIPS], [], 10_000)
    guard.changed([], [], 10_300)
    assert.equal(tap(guard, 'a', 'a', ON_CHIP, 10_360), true)
  })
})

describe('손가락이 아닌 것', () => {
  test('키보드는 자리가 없어 방금 바뀐 것에 걸리지 않고, 누르는 사이 뜻이 바뀐 것만 막는다', () => {
    const guard = new PressGuard()
    guard.changed([CHIPS], [], 10_000)
    guard.down('rir-10', null, 10_100)
    assert.equal(guard.takes('rir-10', true), true)
    guard.down('rir-10', null, 10_100)
    assert.equal(guard.takes('rir-11', true), false)
  })

  test('짝이 없는 클릭은 받는다 — 화면 읽기 프로그램, 스크롤이 된 누르기 뒤의 것', () => {
    const guard = new PressGuard()
    assert.equal(guard.takes('rir-10', true), true)
    guard.down('rir-10', ON_CHIP, 10_000)
    guard.cancel(false)
    assert.equal(guard.takes('rir-11', true), true)
    // 앞에서 손가락으로 누르다 만 것이 화면 읽기 프로그램의 클릭을 막지 않는다
    guard.down('rir-10', ON_CHIP, 10_000)
    assert.equal(guard.takes('rir-11', true), true)
  })

  test('손가락을 대고 있는 사이 키보드로 다음 세트를 완료해도, 뗄 때 다음 세트에 적히지 않는다', () => {
    const guard = new PressGuard()
    guard.down('rir-10', ON_CHIP, 10_000)
    guard.down(null, null, 10_200)
    assert.equal(guard.takes(null, true), true)
    assert.equal(guard.takes('rir-11', false), false)
  })

  test('한 번 누른 것은 한 번만 본다', () => {
    const guard = new PressGuard()
    assert.equal(tap(guard, 'rir-10', 'rir-11'), false)
    assert.equal(guard.takes('rir-11', false), true)
  })
})
