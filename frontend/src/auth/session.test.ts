import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import type { TestContext } from 'node:test'
import { request, stopRefresh } from '../api/client.ts'
import { LoginEnded } from '../api/errors.ts'
import { currentLogin, endLogin, setLoginEndListener, startLogin } from '../api/login.ts'
import type { LoginEnd } from '../api/login.ts'
import { noteLogin, noteLogout, setTabUser, standingOf, tabUser } from '../api/loginRecord.ts'
import { login as sendLogin } from '../api/auth.ts'
import { LOGOUT_LIMIT_MS, noteOpened, restoreLogin, SAVE_WAIT_MS, signIn, signOut } from './session.ts'
import { fakeStorage, json, later, openServer, refused, silent, tick, tokenOf } from '../testing/fakeServer.ts'
import type { FakeServer } from '../testing/fakeServer.ts'

const A = 1
const B = 2
const LOGIN = '/auth/login'
const REFRESH = '/auth/refresh'
const LOGOUT = '/auth/logout'
const ME = '/users/me'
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

  test('이미 끝난 로그인을 끝내려 하면, 그 뒤에 한 로그인은 그대로다', async () => {
    const before = enter()
    const after = enter()
    assert.equal(await signOut(nothing, before), 'none')
    assert.deepEqual([currentLogin(), server.paths(), standingOf(A)], [after, [], 'in'])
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

describe('로그인', () => {
  const who = { email: 'a@example.com', password: 'pw' }
  let entered: (string | null)[]
  beforeEach(() => (entered = []))
  /** 로그인 단추를 누른다. 결과는 글로 남긴다 */
  const press = () => {
    const out = { result: '기다림' }
    signIn(() => sendLogin(who), (me) => entered.push(me.nickname)).then(
      ({ mustReopen }) => (out.result = mustReopen ? '새로 열기' : '들어옴'),
      (err: Error) => (out.result = err instanceof LoginEnded ? '그만둠' : `실패 ${err.message}`),
    )
    return out
  }
  const me = (nickname: string) => json({ nickname })
  const tokens = (userId: number, name = '') => json({ accessToken: tokenOf(userId, name) })
  /** 잠금이 없는 브라우저. 있으면 앞의 것이 끝나야 다음 것을 보내서, 늦은 답이 겹치는 것을 볼 수 없다 */
  const withoutLocks = (t: TestContext) => t.mock.getter(navigator, 'locks', () => undefined)
  /** 쓸 수 있는 로그인인가. 요청이 나가고 답이 온다 */
  const works = async () => {
    server.answers = [json({ ok: true })]
    return request<{ ok: boolean }>('/check').then(({ ok }) => ok, () => false)
  }

  test('프로필까지 읽어야 들어온다', async () => {
    const slow = later()
    server.answers = [tokens(A), slow.answer]
    const first = press()
    await tick()
    assert.deepEqual([first.result, entered], ['기다림', []])
    slow.give({ nickname: '가' })
    await tick()
    assert.deepEqual([first.result, entered, standingOf(A), tabUser()], ['들어옴', ['가'], 'in', A])
  })

  test('프로필을 읽지 못하면 그 로그인만 되돌리고, 다시 로그인할 수 있다', async () => {
    server.answers = [tokens(A), refused(500, 'INTERNAL_ERROR', '오류'), done]
    const first = press()
    await tick()
    assert.deepEqual([first.result, currentLogin(), standingOf(A)], ['실패 오류', null, 'out'])
    assert.deepEqual(server.paths(), [LOGIN, ME, LOGOUT])
    server.answers = [tokens(A), me('가')]
    assert.equal(press().result, '기다림')
    await tick()
    assert.deepEqual([entered, standingOf(A), await works()], [['가'], 'in', true])
  })

  test('프로필을 읽는 동안 다시 눌러도 뒤의 로그인이 끝나지 않는다', async () => {
    const slow = later()
    server.answers = [tokens(A), slow.answer, tokens(A, 'second'), me('가')]
    const [first, second] = [press(), (await tick(), press())]
    await tick()
    assert.deepEqual([first.result, second.result, entered], ['그만둠', '들어옴', ['가']])
    assert.ok(!server.paths().includes(LOGOUT))
    assert.deepEqual([await works(), standingOf(A), ends], [true, 'in', ['left']])
  })

  test('앞의 프로필이 뒤의 답보다 먼저 와도 뒤의 것이 연다', async () => {
    const [profile, login2] = [later(), later()]
    server.answers = [tokens(A), profile.answer, login2.answer, me('가')]
    const first = press()
    await tick()
    const second = press()
    await tick()
    profile.give({ nickname: '앞의 것' })
    await tick()
    assert.deepEqual([first.result, entered], ['그만둠', []])
    login2.give({ accessToken: tokenOf(A, 'second') })
    await tick()
    assert.deepEqual([second.result, entered, await works()], ['들어옴', ['가'], true])
  })

  test('앞의 것이 실패했을 때 뒤의 것이 가는 중이면 나가지도 알리지도 않는다', async () => {
    const [profile, login2] = [later(), later()]
    server.answers = [tokens(A), profile.answer, login2.answer, me('가')]
    const first = press()
    await tick()
    const second = press()
    await tick()
    profile.give({ status: 500, code: 'INTERNAL_ERROR', message: '오류' }, 500)
    await tick()
    assert.deepEqual([first.result, server.paths().includes(LOGOUT)], ['그만둠', false])
    login2.give({ accessToken: tokenOf(A, 'second') })
    await tick()
    assert.deepEqual([second.result, entered, standingOf(A), await works()], ['들어옴', ['가'], 'in', true])
  })

  test('앞의 것이 연 로그인은, 뒤의 것이 실패하면 뒤의 것이 되돌린다', async () => {
    const profile = later()
    server.answers = [tokens(A), profile.answer, refused(401, 'INVALID_CREDENTIALS', '틀림'), done]
    const first = press()
    await tick()
    const second = press()
    await tick()
    assert.deepEqual([first.result, second.result, entered], ['그만둠', '실패 틀림', []])
    assert.deepEqual([currentLogin(), standingOf(A), server.paths().at(-1)], [null, 'out', LOGOUT])
  })

  test('나가는 중에 다시 눌렀으면 나갔다고 적지 않는다. 늦은 로그아웃의 답은 끊는다', async (t) => {
    withoutLocks(t)
    let logout: AbortSignal | null | undefined
    server.always.set(LOGOUT, (init) => {
      logout = init.signal
      return silent(init)
    })
    server.answers = [tokens(A), refused(500, 'INTERNAL_ERROR', '오류'), tokens(A, 'second'), me('가')]
    const first = press()
    await tick()
    const second = press()
    await tick()
    assert.deepEqual([first.result, second.result, logout?.aborted], ['그만둠', '들어옴', true])
    assert.deepEqual([standingOf(A), await works()], ['in', true])
  })

  test('앞의 로그인 요청은 끊는다 — 늦게 온 답이 쿠키와 적힌 것을 되돌리지 않게', async (t) => {
    withoutLocks(t)
    const first = later()
    server.answers = [first.answer, tokens(A, 'second'), me('가')]
    const [one, two] = [press(), press()]
    await tick()
    assert.deepEqual([one.result, two.result, server.sent[0].init.signal?.aborted], ['그만둠', '들어옴', true])
  })

  test('앞 사람의 프로필을 읽는 동안 다른 사람이 로그인하면 앞 사람으로 들어가지 않고 새로 연다', async () => {
    const profile = later()
    server.answers = [tokens(A), profile.answer, tokens(B)]
    const first = press()
    await tick()
    const second = press()
    await tick()
    profile.give({ nickname: '가' })
    await tick()
    assert.deepEqual([first.result, second.result, entered], ['그만둠', '새로 열기', []])
    assert.deepEqual([standingOf(B), tabUser(), server.paths()], ['in', B, [LOGIN, ME, LOGIN]])
  })

  test('이미 들어와 있는 사람이 한 번 더 하면 그 로그인을 잇는다. 하던 저장도 끊기지 않는다', async () => {
    server.answers = [tokens(A), me('가')]
    press()
    await tick()
    const before = currentLogin()
    const slow = later()
    server.answers = [slow.answer, tokens(A, 'second')]
    const save = request('/save', edit)
    const again = press()
    await tick()
    assert.deepEqual([again.result, currentLogin(), entered], ['들어옴', before, ['가']])
    slow.give({ ok: true })
    assert.deepEqual(await save, { ok: true })
    await works()
    assert.equal(server.auth(server.sent.length - 1), `Bearer ${tokenOf(A, 'second')}`)
  })

  test('들어와 있는 사람이 한 번 더 한 것이 실패해도 들어와 있는 로그인은 그대로다', async () => {
    server.answers = [tokens(A), me('가'), refused(401, 'INVALID_CREDENTIALS', '틀림')]
    press()
    await tick()
    const again = press()
    await tick()
    assert.deepEqual([again.result, await works(), server.paths().includes(LOGOUT)], ['실패 틀림', true, false])
  })

  test('앱을 켜며 되살리는 중이면 로그인이 이긴다', async () => {
    noteLogin(A)
    const profile = later()
    server.answers = [tokens(A), profile.answer, tokens(A, 'second'), me('가')]
    const restored = restoreLogin().then(() => request(ME))
    await tick()
    const pressed = press()
    await assert.rejects(restored, LoginEnded)
    await tick()
    assert.deepEqual([pressed.result, entered, await works()], ['들어옴', ['가'], true])
  })

  test('되살아나 열린 화면에서 한 번 더 로그인해도 그 로그인을 잇는다', async () => {
    noteLogin(A)
    server.answers = [tokens(A)]
    const login = await restoreLogin()
    noteOpened(login!)
    server.answers = [tokens(A, 'second')]
    const again = press()
    await tick()
    assert.deepEqual([again.result, currentLogin(), ends], ['들어옴', login, []])
  })

  test('앞의 로그아웃을 마저 하는 중에 로그인하면 그 로그인은 끝나지 않는다', async (t) => {
    withoutLocks(t)
    noteLogin(A)
    noteLogout(A)
    server.always.set(LOGOUT, silent)
    server.answers = [tokens(A), tokens(A, 'second'), me('가')]
    const restored = restoreLogin()
    await tick()
    const pressed = press()
    assert.equal(await restored, null)
    await tick()
    assert.deepEqual([pressed.result, standingOf(A), await works()], ['들어옴', 'in', true])
  })

  test('차례를 기다리던 앞의 로그인 요청은 보내지 않는다', async () => {
    const turn = later()
    server.answers = [turn.answer, tokens(A, 'third'), me('가')]
    const refresh = request(REFRESH, { method: 'POST', anonymous: true, changesCookie: true })
    await tick()
    const waiting = [press(), press()]
    await tick()
    turn.give({})
    await refresh
    while (waiting[1].result === '기다림') await tick()
    assert.deepEqual(waiting.map(({ result }) => result), ['그만둠', '들어옴'])
    assert.deepEqual(server.paths(), [REFRESH, LOGIN, ME])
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
