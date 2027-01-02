/// <reference lib="dom" />
import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import { fakeStorage } from '../testing/fakeServer.ts'
import { BROWSER_KEY, changeSince, loginNo, noteLogin, noteLogout, noteRestored, signedIn, standingOf } from './loginRecord.ts'
import { watchLogin } from './loginWatch.ts'

const A = 1
const B = 2

beforeEach(() => {
  globalThis.localStorage = fakeStorage()
})

/** D-59 전의 화면이 적은 것 */
const oldNote = (userId: number, isOut: boolean) => localStorage.setItem(BROWSER_KEY, JSON.stringify({ userId, isOut }))
/** 표에는 때가 들어 있다 */
const later = () => new Promise((resolve) => setTimeout(resolve, 2))

describe('다른 탭에서 바뀐 것', () => {
  /** A가 로그인한 뒤에 다른 탭에서 {@code happen}이 있었다 */
  const since = (happen: () => void) => {
    noteLogin(A)
    const mine = { userId: A, no: loginNo() }
    happen()
    return changeSince(mine)
  }

  test('나갔다 · 다른 사람이다 · 나갔다 다시 들어왔다 · 그대로다', () => {
    assert.equal(since(() => undefined), 'none')
    assert.equal(since(() => noteLogout(A)), 'out')
    assert.equal(since(() => noteLogin(B)), 'switched')
    assert.equal(since(() => (noteLogout(A), noteLogin(A))), 'again')
    assert.equal(since(() => (noteLogin(B), noteLogin(A))), 'again')
    assert.equal(since(() => (noteLogin(B), noteLogout(B))), 'out')
  })

  test('나가지 않은 같은 사람이 다시 로그인하거나 새로고침한 것은 그대로다', () => {
    assert.equal(since(() => noteLogin(A)), 'none')
    assert.equal(since(() => noteRestored(A)), 'none')
  })

  test('늦게 적은 로그아웃은 그 사이 로그인한 사람을 내보내지 않는다', () => {
    noteLogin(A)
    noteLogin(B)
    const b = { userId: B, no: loginNo() }
    noteLogout(A)
    assert.deepEqual([changeSince(b), standingOf(B)], ['none', 'in'])
  })

  test('배포 전에 로그인한 사람의 것에는 번호가 없다 — 아무도 내보내지 않고, 다음에 열 때 붙인다', () => {
    oldNote(A, false)
    const mine = { userId: A, no: loginNo() }
    assert.deepEqual([mine.no, changeSince(mine)], [null, 'none'])
    noteRestored(A)
    assert.notEqual(loginNo(), null)
    assert.equal(changeSince(mine), 'none')
  })

  test('옛 화면을 켜 둔 탭이 적은 것도 읽는다', () => {
    assert.equal(since(() => oldNote(A, false)), 'none')
    assert.equal(since(() => oldNote(A, true)), 'out')
    assert.equal(since(() => oldNote(B, false)), 'switched')
  })

  test('적어 둔 것이 없거나 깨졌거나 저장소가 막혔으면 바뀐 것을 모른다 — 서버가 준 것을 믿는다', () => {
    assert.equal(since(() => localStorage.removeItem(BROWSER_KEY)), 'none')
    assert.equal(since(() => localStorage.setItem(BROWSER_KEY, '{')), 'none')
    const get = () => {
      throw new DOMException('막혔다', 'SecurityError')
    }
    Object.defineProperty(globalThis, 'localStorage', { get, configurable: true })
    try {
      noteLogin(A)
      assert.deepEqual([changeSince({ userId: A, no: null }), loginNo(), signedIn()], ['none', null, null])
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage(), configurable: true, writable: true })
    }
  })

  test('로그인해 있는 사람의 표 — 로그인할 때마다 바뀌고, 새로고침에는 그대로고, 나가면 없다', async () => {
    assert.equal(signedIn(), null)
    noteLogin(A)
    const first = signedIn()
    await later()
    noteLogin(A)
    const second = signedIn()
    assert.equal(second?.userId, A)
    assert.notEqual(second?.mark, first?.mark)
    await later()
    noteRestored(A)
    assert.deepEqual(signedIn(), second)
    noteLogout(A)
    assert.equal(signedIn(), null)
  })
})

test('다른 탭이 적었을 때와 화면에 돌아왔을 때 부른다. 그만두면 부르지 않는다', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const view = new EventTarget()
  Object.assign(globalThis, { window: view, document: page })
  let times = 0
  const stop = watchLogin(() => times++)
  const wrote = (key: string | null) => view.dispatchEvent(Object.assign(new Event('storage'), { key }))
  const shown = (visibilityState: string) => {
    page.visibilityState = visibilityState
    page.dispatchEvent(new Event('visibilitychange'))
  }
  const after = (act: () => unknown) => {
    times = 0
    act()
    return times
  }
  assert.equal(after(() => wrote(BROWSER_KEY)), 1)
  assert.equal(after(() => wrote(null)), 1)
  assert.equal(after(() => wrote('balancefit.tint')), 0)
  assert.equal(after(() => shown('visible')), 1)
  assert.equal(after(() => view.dispatchEvent(new Event('pageshow'))), 1)
  assert.equal(after(() => shown('hidden')), 0)
  stop()
  assert.equal(after(() => (wrote(BROWSER_KEY), shown('visible'))), 0)
})
