import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { ApiError, LoginEnded } from './errors.ts'
import {
  accessTokenOf,
  boundToLogin,
  canStartLogin,
  currentLogin,
  endLogin,
  isCurrent,
  renewToken,
  setLoginEndListener,
  startLogin,
  userIdOf,
} from './login.ts'
import type { LoginEnd } from './login.ts'
import { tokenOf } from '../testing/fakeServer.ts'

const A = 1
const B = 2

let ends: [LoginEnd, number][]
beforeEach(() => {
  ends = []
  setLoginEndListener((end, { userId }) => ends.push([end, userId]))
})
afterEach(() => {
  endLogin('left')
  setLoginEndListener(null)
})

describe('한 번의 로그인', () => {
  test('토큰을 새로 받아도 같은 로그인이다', () => {
    const login = startLogin(tokenOf(A, 'first'))
    renewToken(login, tokenOf(A, 'second'))
    assert.ok(isCurrent(login))
    assert.equal(currentLogin(), login)
    assert.equal(accessTokenOf(login), tokenOf(A, 'second'))
    assert.deepEqual(ends, [])
  })

  test('나갔다 들어오면 같은 사람이어도 다른 로그인이다', () => {
    const before = startLogin(tokenOf(A, 'first'))
    endLogin('left')
    assert.equal(currentLogin(), null)
    const now = startLogin(tokenOf(A, 'second'))
    assert.notEqual(now, before)
    assert.deepEqual([now.userId, isCurrent(before), accessTokenOf(before)], [A, false, null])
    // 끝난 로그인의 늦은 토큰은 새 로그인을 바꾸지 않는다
    renewToken(before, tokenOf(A, 'late'))
    assert.equal(accessTokenOf(now), tokenOf(A, 'second'))
  })

  test('끝나면 신호가 먼저 울리고, 한 번만 알린다', () => {
    const login = startLogin(tokenOf(A))
    let heard: unknown
    login.ended.addEventListener('abort', () => {
      heard = login.ended.reason
      assert.equal(currentLogin(), null)
      assert.deepEqual(ends, [])
    })
    endLogin('expired')
    endLogin('switched')
    assert.ok(heard instanceof LoginEnded)
    assert.deepEqual(ends, [['expired', A]])
  })

  test('로그인한 채로 다시 로그인하면 앞의 것이 끝난다', () => {
    const before = startLogin(tokenOf(A, 'first'))
    const now = startLogin(tokenOf(A, 'second'))
    assert.ok(before.ended.aborted)
    assert.ok(!now.ended.aborted)
    assert.deepEqual(ends, [['left', A]])
  })

  test('한 번 연 앱에는 다른 사람이 로그인하지 못한다 — 나간 뒤에도', () => {
    startLogin(tokenOf(A))
    endLogin('left')
    assert.deepEqual([canStartLogin(A), canStartLogin(B)], [true, false])
    assert.throws(() => startLogin(tokenOf(B)))
    assert.equal(currentLogin(), null)
  })
})

describe('나중에 할 일', () => {
  test('만든 로그인이 이어지면 한다', async () => {
    const login = startLogin(tokenOf(A))
    const work = boundToLogin(() => Promise.resolve('했다'))
    renewToken(login, tokenOf(A, 'second'))
    assert.equal(await work(), '했다')
  })

  test('만든 로그인이 끝났으면 하지 않는다 — 나갔어도, 같은 사람이 다시 들어왔어도, 로그인 전에 만들었어도', async () => {
    let did = 0
    const make = () => boundToLogin(() => Promise.resolve(++did))
    const early = make()
    startLogin(tokenOf(A))
    const work = make()
    endLogin('left')
    await assert.rejects(work(), LoginEnded)
    startLogin(tokenOf(A))
    await assert.rejects(work(), LoginEnded)
    await assert.rejects(early(), LoginEnded)
    assert.equal(did, 0)
  })
})

describe('토큰의 주인', () => {
  test('읽는다', () => {
    assert.equal(userIdOf(tokenOf(42)), 42)
    // base64url이라 -와 _가 들어 있고 =가 없다
    const body = Buffer.from(JSON.stringify({ sub: '7', name: '\u00fb\u00ff~~?>' })).toString('base64url')
    assert.match(body, /[-_]/)
    assert.equal(userIdOf(`h.${body}.s`), 7)
  })

  test('읽을 수 없으면 알릴 수 있는 실패다', () => {
    for (const token of ['', 'a.b', 'h.%%%.s', `h.${btoa('{}')}.s`, `h.${btoa('{"sub":"kim"}')}.s`]) {
      assert.throws(
        () => userIdOf(token),
        (err) => err instanceof ApiError && err.message !== '',
      )
    }
  })
})
