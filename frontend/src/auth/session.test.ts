import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { request, stopRefresh } from '../api/client.ts'
import { LoginEnded } from '../api/errors.ts'
import { currentLogin, endLogin, setLoginEndListener, startLogin } from '../api/login.ts'
import type { LoginEnd } from '../api/login.ts'
import { noteLogin, noteLogout, setTabUser, standingOf, tabUser } from '../api/loginRecord.ts'
import { LOGOUT_LIMIT_MS, restoreLogin, SAVE_WAIT_MS, signOut } from './session.ts'
import { fakeStorage, json, later, openServer, refused, silent, tick, tokenOf } from '../testing/fakeServer.ts'
import type { FakeServer } from '../testing/fakeServer.ts'

const A = 1
const B = 2
const REFRESH = '/auth/refresh'
const LOGOUT = '/auth/logout'
const edit = { method: 'PATCH', body: { value: 'A가 적은 것' } } as const
const nothing = () => Promise.resolve()
const done = () => new Response(null, { status: 204 })

let server: FakeServer
let ends: LoginEnd[]
beforeEach(() => {
  globalThis.localStorage = fakeStorage()
  globalThis.sessionStorage = fakeStorage()
  server = openServer()
  ends = []
  setLoginEndListener((end) => ends.push(end))
})
afterEach(() => {
  setLoginEndListener(null)
  endLogin('left')
  stopRefresh()
  server.close()
  mock.timers.reset()
})

const enter = () => {
  noteLogin(A)
  return startLogin(tokenOf(A))
}
const fail = () => Promise.reject(new TypeError('Failed to fetch'))
/** {@code ms}만큼 시간이 간다. 그 사이 이어지는 일도 마저 한다 */
const pass = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) {
    mock.timers.tick(Math.min(100, left))
    await tick()
  }
}

describe('앱을 켤 때', () => {
  const cookieOf = (userId: number) => server.always.set(REFRESH, json({ accessToken: tokenOf(userId) }))

  test('쿠키로 되살린다', async () => {
    noteLogin(A)
    cookieOf(A)
    const login = await restoreLogin()
    assert.equal(login?.userId, A)
    assert.equal(currentLogin(), login)
  })

  test('누가 로그인했는지 적어 둔 것이 없으면 받은 대로 믿고, 그때부터 적는다', async () => {
    cookieOf(A)
    assert.equal((await restoreLogin())?.userId, A)
    assert.equal(standingOf(B), 'replaced')
  })

  test('나간 사람의 쿠키가 남아 있으면 열지 않고, 로그아웃을 마저 한다', async () => {
    noteLogin(A)
    noteLogout(A)
    cookieOf(A)
    server.always.set(LOGOUT, done)
    assert.equal(await restoreLogin(), null)
    assert.equal(currentLogin(), null)
    assert.deepEqual(server.paths(), [REFRESH, LOGOUT])
    assert.equal(standingOf(A), 'out')
  })

  test('마저 하는 로그아웃이 또 닿지 못해도 열지 않는다', async () => {
    noteLogin(A)
    noteLogout(A)
    cookieOf(A)
    server.always.set(LOGOUT, fail)
    assert.equal(await restoreLogin(), null)
    assert.deepEqual([currentLogin(), standingOf(A)], [null, 'out'])
  })

  test('다음 사람이 로그인한 뒤에 되돌아온 앞 사람의 쿠키로는 열지 않는다. 다음 사람의 적힌 것도 그대로다', async () => {
    noteLogin(B)
    cookieOf(A)
    assert.equal(await restoreLogin(), null)
    assert.deepEqual([currentLogin(), standingOf(B), server.paths()], [null, 'in', [REFRESH]])
  })

  test('쿠키가 없거나 닿지 못하면 로그인하지 않은 것이다', async () => {
    server.answers = [refused(401, 'TOKEN_INVALID'), fail]
    await assert.rejects(restoreLogin())
    await assert.rejects(restoreLogin())
    assert.equal(currentLogin(), null)
  })

  test('저장소가 막힌 브라우저에서도 열린다', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      get: () => {
        throw new DOMException('막혔다', 'SecurityError')
      },
      configurable: true,
    })
    try {
      cookieOf(A)
      assert.equal((await restoreLogin())?.userId, A)
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage(), configurable: true, writable: true })
    }
  })
})

describe('로그아웃', () => {
  test('밀린 것이 없으면 기다리지 않는다', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    enter()
    server.always.set(LOGOUT, done)
    // 시간이 하나도 가지 않았는데 끝난다
    assert.equal(await signOut(nothing), 'none')
    assert.deepEqual([currentLogin(), ends, standingOf(A)], [null, ['left'], 'out'])
  })

  test('밀린 저장이 끝난 뒤에 서버에 알린다', async () => {
    enter()
    const slow = later()
    server.answers = [slow.answer]
    server.always.set(LOGOUT, done)
    const save = request('/save', edit)
    const out = signOut(nothing)
    await tick()
    assert.deepEqual(server.paths(), ['/save'])
    slow.give({ ok: true })
    assert.equal(await out, 'none')
    assert.deepEqual([await save, server.paths()], [{ ok: true }, ['/save', LOGOUT]])
  })

  test('저장이 끝나지 않으면 3초 뒤에 나가고, 저장됐는지 모른다고 한다', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    enter()
    server.answers = [silent]
    server.always.set(LOGOUT, done)
    const save = request('/save', edit).catch((err: unknown) => err)
    let unsaved: string | undefined
    void signOut(nothing).then((it) => (unsaved = it))
    await pass(SAVE_WAIT_MS - 100)
    assert.deepEqual(server.paths(), ['/save'])
    await pass(200)
    assert.deepEqual([unsaved, server.paths(), currentLogin()], ['unsure', ['/save', LOGOUT], null])
    // 저장을 기다리던 화면도 여기서 끝난다
    const err = await save
    assert.ok(err instanceof LoginEnded && err.wasSent)
  })

  test('서버가 거절한 저장이 있으면 저장하지 못했다고 한다', async () => {
    enter()
    const slow = later()
    server.answers = [slow.answer]
    server.always.set(LOGOUT, done)
    void request('/save', edit).catch(() => undefined)
    const out = signOut(nothing)
    await tick()
    slow.give({ status: 400, code: 'VALIDATION_FAILED', message: '안 돼요' }, 400)
    assert.equal(await out, 'unsaved')
  })

  test('서버에 닿지 못해도 나간다. 다음에 그 사람의 쿠키를 만나면 마저 한다', async () => {
    enter()
    server.always.set(LOGOUT, fail)
    assert.equal(await signOut(nothing), 'none')
    assert.deepEqual([currentLogin(), standingOf(A)], [null, 'out'])
  })

  test('로그아웃의 답이 오지 않으면 5초 뒤에 나간다. 저장을 기다린 시간은 넣지 않는다', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    enter()
    server.answers = [silent]
    server.always.set(LOGOUT, silent)
    void request('/save', edit).catch(() => undefined)
    let isOut = false
    void signOut(nothing).then(() => (isOut = true))
    await pass(SAVE_WAIT_MS + LOGOUT_LIMIT_MS - 200)
    assert.ok(!isOut)
    await pass(400)
    assert.ok(isOut)
    assert.equal(currentLogin(), null)
  })

  test('만료된 채로 나가도 끝난다 — 재발급이 되면 서버에 알리고, 안 되면 그대로 나간다', async () => {
    enter()
    server.answers = [refused(401, 'TOKEN_EXPIRED'), json({ accessToken: tokenOf(A, 'new') }), done]
    assert.equal(await signOut(nothing), 'none')
    assert.deepEqual(server.paths(), [LOGOUT, REFRESH, LOGOUT])

    server.sent.length = 0
    enter()
    server.answers = [refused(401, 'TOKEN_EXPIRED'), refused(401, 'TOKEN_INVALID')]
    assert.equal(await signOut(nothing), 'none')
    assert.deepEqual([server.paths(), currentLogin()], [[LOGOUT, REFRESH], null])
  })

  test('로그인이 살아 있을 때 할 일은 나가기 전에 한다. 실패하거나 끝나지 않아도 나간다', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    server.always.set(LOGOUT, done)
    for (const before of [() => Promise.reject(new Error('실패')), () => new Promise(() => undefined)]) {
      enter()
      let isOut = false
      void signOut(() => {
        assert.ok(currentLogin())
        return before()
      }).then(() => (isOut = true))
      await pass(SAVE_WAIT_MS + 100)
      assert.ok(isOut)
    }
  })

  test('그 사이 다른 탭에서 다른 사람이 로그인했으면 그 사람의 쿠키를 지우지 않는다', async () => {
    enter()
    noteLogin(B)
    assert.equal(await signOut(nothing), 'none')
    assert.deepEqual([server.paths(), standingOf(B), currentLogin()], [[], 'in', null])
  })

  test('되풀이해도 요청이 늘지 않는다', async () => {
    server.always.set(LOGOUT, done)
    for (let i = 0; i < 20; i++) {
      enter()
      assert.equal(await signOut(nothing), 'none')
    }
    assert.equal(server.sent.length, 20)
    assert.equal(ends.length, 20)
    assert.equal(await signOut(nothing), 'none')
    assert.equal(server.sent.length, 20)
  })
})

describe('누가 쓰던 것인지', () => {
  test('사용자 번호만 적는다', () => {
    noteLogin(A)
    noteLogout(A)
    setTabUser(A)
    const stored = [localStorage, sessionStorage].map((it) => it.getItem(it.key(0)!))
    assert.deepEqual(stored, ['{"userId":1,"isOut":true}', '1'])
  })

  test('앞 사람이 나가도 다음 사람이 로그인한 것은 그대로다', () => {
    noteLogin(A)
    noteLogin(B)
    noteLogout(A)
    assert.deepEqual([standingOf(A), standingOf(B)], ['replaced', 'in'])
  })

  test('깨진 것은 없는 것이다', () => {
    for (const broken of ['{', 'null', '3', '{"userId":"1"}']) {
      localStorage.setItem('balancefit.login', broken)
      assert.equal(standingOf(A), 'in')
    }
    for (const broken of ['', 'kim', '-1', '1.5']) {
      sessionStorage.setItem('balancefit.tab-user', broken)
      assert.equal(tabUser(), null)
    }
  })
})
