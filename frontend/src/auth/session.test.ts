import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import type { TestContext } from 'node:test'
import { request, stopRefresh } from '../api/client.ts'
import { LoginEnded } from '../api/errors.ts'
import { canStartLogin, currentLogin, endIfChanged, endLogin, setLoginEndListener, startLogin } from '../api/login.ts'
import type { LoginEnd } from '../api/login.ts'
import { noteLogin, noteLogout, setTabUser, standingOf, tabUser } from '../api/loginRecord.ts'
import { login as sendLogin } from '../api/auth.ts'
import { followOther, LOGOUT_LIMIT_MS, noteDead, noteOpened, openByCookie, restoreLogin, SAVE_WAIT_MS, signIn, signOut } from './session.ts'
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

// 맨 먼저 둔다. 이 앱을 쓴 사람은 나가도 잊지 않아, 뒤에서는 이 조건을 만들 수 없다
test('새로고침해 이 앱에서는 아직 아무도 로그인하지 않았어도, 이 탭을 쓰던 사람과 다르면 알린다', () => {
  assert.equal(canStartLogin(B), true)
  setTabUser(A)
  noteLogin(B)
  assert.equal(followOther(), 'tell')
})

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

  test('번호 없이 적혀 있던 사람(배포 전에 로그인)도 되살리면 번호가 붙어, 그 뒤 나갔다 들어온 것을 안다', async () => {
    localStorage.setItem('balancefit.login', JSON.stringify({ userId: A, isOut: false }))
    cookieOf(A)
    const login = (await restoreLogin())!
    assert.notEqual(login.no, null)
    endIfChanged(login)
    assert.equal(currentLogin(), login)
    noteLogout(A)
    noteLogin(A)
    endIfChanged(login)
    assert.equal(currentLogin(), null)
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

describe('쿠키로 여는 것', () => {
  let entered: string[]
  beforeEach(() => (entered = []))
  const open = () => openByCookie((me) => entered.push(me.nickname))
  const cookieOf = (userId: number, name = '') => json({ accessToken: tokenOf(userId, name) })
  const me = (nickname: string) => json({ nickname })

  test('되살려서 연다. 겹쳐 불러도 한 번만 묻는다', async () => {
    server.answers = [cookieOf(A), me('가')]
    assert.deepEqual(await Promise.all([open(), open(), open()]), ['opened', 'opened', 'opened'])
    assert.deepEqual([server.paths(), entered, tabUser()], [[REFRESH, ME], ['가'], A])
  })

  test('이 탭을 쓰던 사람과 다르면 열지 않는다', async () => {
    setTabUser(B)
    server.answers = [cookieOf(A)]
    assert.equal(await open(), 'none')
    assert.deepEqual([server.paths(), entered, ends, tabUser()], [[REFRESH], [], ['switched'], B])
  })

  const html = () => new Response('<html>와이파이에 로그인하세요</html>', { status: 200 })
  const plain = (status: number) => () => new Response('프록시의 답', { status })
  const unsure = [fail, refused(500, 'X'), refused(503, 'X'), refused(403, 'X'), plain(502), plain(404), html]

  test('로그인해 있던 것이 끝났다는 답이면 만료다', async () => {
    for (const answers of [[refused(401, 'TOKEN_INVALID')], [refused(401, 'AUTHENTICATION_REQUIRED')], [cookieOf(A), refused(404, 'RESOURCE_NOT_FOUND')]]) {
      noteLogin(A)
      server.sent.length = 0
      server.answers = [...answers]
      assert.equal(await open(), 'expired')
      assert.deepEqual([server.sent.length, currentLogin(), entered], [answers.length, null, []])
      // 되풀이해 묻지 않는다
      assert.equal(followOther(), 'stay')
    }
  })

  test('닿지 못했거나 서버가 잘못됐으면 모르는 것이다. 만료라고 하지 않는다', async () => {
    for (const answer of unsure) {
      noteLogin(A)
      server.answers = [answer]
      assert.equal(await open(), 'unsure')
      assert.deepEqual([currentLogin(), entered, ends], [null, [], []])
      // 다시 묻는 것은 안내 화면이 한다
      assert.equal(followOther(), 'stay')
    }
  })

  test('이 브라우저에 로그인해 있는 사람이 없으면, 닿지 못해도 로그인하지 않은 것이다', async () => {
    for (const before of [() => undefined, () => (noteLogin(A), noteLogout(A))]) {
      before()
      for (const answer of [...unsure, refused(401, 'AUTHENTICATION_REQUIRED')]) {
        server.answers = [answer]
        assert.equal(await open(), 'none')
      }
    }
  })

  test('프로필만 받지 못했으면 다음에는 프로필만 묻는다. 재발급을 되풀이하지 않는다', async () => {
    noteLogin(A)
    server.answers = [cookieOf(A), ...unsure, me('가')]
    for (let i = 0; i < unsure.length; i++) assert.equal(await open(), 'unsure')
    assert.equal(await open(), 'opened')
    assert.deepEqual([server.paths(), entered], [[REFRESH, ...unsure.map(() => ME), ME], ['가']])
  })

  test('프로필을 다시 물으려는데 그 사이 다른 탭에서 바뀌었으면 그 토큰으로 묻지 않는다', async () => {
    noteLogin(A)
    server.answers = [cookieOf(A), fail]
    assert.equal(await open(), 'unsure')
    noteLogout(A)
    assert.equal(await open(), 'none')
    assert.deepEqual([server.paths(), ends, currentLogin()], [[REFRESH, ME], ['out'], null])
  })

  test('프로필의 답이 5초 안에 오지 않으면 그만 기다린다', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    noteLogin(A)
    server.answers = [cookieOf(A), silent]
    let opened: string | undefined
    void open().then((it) => (opened = it))
    await tick()
    await pass(4_900)
    assert.equal(opened, undefined)
    await pass(200)
    assert.equal(opened, 'unsure')
  })

  test('모르는 사이 다른 사람이 로그인했으면 모른다고 하지 않는다', async () => {
    noteLogin(A)
    setTabUser(A)
    server.answers = [() => (noteLogin(B), fail())]
    assert.deepEqual([await open(), followOther()], ['none', 'tell'])
  })

  test('여는 사이 다른 탭에서 나갔다 들어왔으면 그 로그인으로 다시 연다. 빈 화면에 멈추지 않는다', async () => {
    noteLogin(A)
    const again = () => {
      noteLogout(A)
      noteLogin(A)
    }
    // 프로필을 읽는 사이에 바뀌었고, 다음 요청이 그것을 안다
    const slow = later()
    server.answers = [cookieOf(A), slow.answer, cookieOf(A, 'second'), me('가')]
    const opening = open()
    await tick()
    again()
    endIfChanged(currentLogin()!)
    assert.equal(await opening, 'opened')
    assert.deepEqual([server.paths(), entered, ends], [[REFRESH, ME, REFRESH, ME], ['가'], ['again']])
    assert.equal(server.auth(3), `Bearer ${tokenOf(A, 'second')}`)
  })

  test('쿠키를 묻는 사이 나갔다 들어왔으면 다시 묻고, 나가기만 했으면 그만둔다', async () => {
    for (const isBack of [true, false]) {
      noteLogin(A)
      entered = []
      const dead = () => {
        noteLogout(A)
        if (isBack) noteLogin(A)
        return refused(401, 'TOKEN_INVALID')()
      }
      server.answers = [dead, cookieOf(A), me('가')]
      assert.equal(await open(), isBack ? 'opened' : 'none')
      assert.deepEqual([entered, currentLogin() !== null], [isBack ? ['가'] : [], isBack])
      endLogin('left')
    }
  })

  test('여는 사이 다른 사람이 로그인했으면 열지 않고 알린다', async () => {
    noteLogin(A)
    const slow = later()
    server.answers = [cookieOf(A), slow.answer]
    const opening = open()
    await tick()
    noteLogin(B)
    endIfChanged(currentLogin()!)
    assert.equal(await opening, 'none')
    assert.deepEqual([entered, ends, currentLogin(), tabUser()], [[], ['switched'], null, A])
    assert.deepEqual([server.paths(), followOther()], [[REFRESH, ME], 'tell'])
  })

  test('쿠키를 묻는 사이 다른 사람이 로그인했으면 그 쿠키로 들어가지 않는다', async () => {
    noteLogin(A)
    setTabUser(A)
    const switched = (userId: number) => () => {
      noteLogin(B)
      return cookieOf(userId)()
    }
    for (const userId of [A, B]) {
      noteLogin(A)
      server.answers = [switched(userId)]
      assert.equal(await open(), 'none')
      assert.deepEqual([entered, currentLogin(), followOther()], [[], null, 'tell'])
    }
  })
})

describe('로그인 화면에 있는 탭', () => {
  test('로그인한 사람이 없으면 그대로 있는다', () => {
    assert.equal(followOther(), 'stay')
    noteLogin(A)
    noteLogout(A)
    assert.equal(followOther(), 'stay')
  })

  test('쓰던 사람이 없거나 같은 사람이면 열고, 다른 사람이면 알린다', () => {
    noteLogin(A)
    assert.equal(followOther(), 'open')
    setTabUser(A)
    assert.equal(followOther(), 'open')
    noteLogin(B)
    assert.equal(followOther(), 'tell')
  })

  test('이 앱에서 로그인했다 나간 사람과 다르면 알린다. 나가며 누가 쓰던 탭인지 지웠어도 그렇다', () => {
    enter()
    endLogin('left')
    noteLogin(B)
    assert.deepEqual([tabUser(), followOther()], [null, 'tell'])
  })

  test('만료된 로그인은 다시 묻지 않고, 새로 로그인하면 연다', async () => {
    noteLogin(A)
    noteDead()
    assert.equal(followOther(), 'stay')
    await new Promise((resolve) => setTimeout(resolve, 2))
    noteLogin(A)
    assert.equal(followOther(), 'open')
  })

  test('로그인을 눌러 답을 기다리는 중이면 끝날 때까지 그대로 있는다', async () => {
    const slow = later()
    server.answers = [slow.answer]
    const pressed = signIn(() => sendLogin({ email: 'a@example.com', password: 'pw' }), () => undefined)
    await tick()
    noteLogin(A)
    assert.equal(followOther(), 'stay')
    slow.give({ status: 401, code: 'INVALID_CREDENTIALS', message: '틀림' }, 401)
    await assert.rejects(pressed)
    assert.equal(followOther(), 'open')
  })
})

describe('누가 쓰던 것인지', () => {
  test('사용자 번호와 이 브라우저가 붙인 번호 · 때만 적는다', () => {
    noteLogin(A)
    noteLogout(A)
    setTabUser(A)
    const [browser, tab] = [localStorage, sessionStorage].map((it) => it.getItem(it.key(0)!)!)
    const { no, at, ...rest } = JSON.parse(browser) as Record<string, unknown>
    assert.deepEqual([rest, typeof no, typeof at, tab], [{ userId: 1, isOut: true }, 'string', 'number', '1'])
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
