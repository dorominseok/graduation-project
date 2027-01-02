import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { request, stopRefresh } from './client.ts'
import { ApiError, LoginEnded, isUnsure } from './errors.ts'
import { fakeStorage, json, later, openServer, refused, silent, tick, tokenOf } from '../testing/fakeServer.ts'
import type { Answer, FakeServer } from '../testing/fakeServer.ts'
import { accessTokenOf, boundToLogin, currentLogin, endLogin, setLoginEndListener, startLogin } from './login.ts'
import type { LoginEnd } from './login.ts'
import { noteLogin, noteLogout } from './loginRecord.ts'
import { finishSaves, pendingSaves, unfinishedSaves } from './saves.ts'

const A = 1
const B = 2
const FIRST = tokenOf(A, 'first')
const NEW = tokenOf(A, 'new')

let server: FakeServer
let ends: LoginEnd[]

beforeEach(() => {
  globalThis.localStorage = fakeStorage()
  server = openServer()
  ends = []
  startLogin(FIRST)
  setLoginEndListener((end) => ends.push(end))
})
afterEach(() => {
  setLoginEndListener(null)
  endLogin('left')
  server.close()
  mock.timers.reset()
})

/** 머리만 오고 본문은 오다가 끊긴다 */
const cut = (status = 200) => () =>
  new Response(
    new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('{"id":1,"it'))
        stream.error(new TypeError('network error'))
      },
    }),
    { status },
  )
/** 머리만 오고 본문이 오지 않는다. 신호가 오면 그 까닭으로 끊긴다 */
const stuckBody: Answer = ({ signal }) =>
  new Response(
    new ReadableStream({
      start(stream) {
        signal?.addEventListener('abort', () => stream.error(signal.reason))
      },
    }),
  )
const caught = async (work: Promise<unknown>): Promise<unknown> => {
  try {
    await work
  } catch (err) {
    return err
  }
  return assert.fail('실패해야 한다')
}
const unreachable = (err: unknown, message = '서버에 연결하지 못했어요') => {
  assert.ok(err instanceof ApiError)
  assert.deepEqual([err.status, err.code, err.message], [0, 'NETWORK_ERROR', message])
  assert.ok(isUnsure(err))
}
const ended = (err: unknown, wasSent: boolean) => {
  assert.ok(err instanceof LoginEnded)
  // 알림으로 뜨지 않고, 보낸 것은 저장됐는지 모르는 것이다
  assert.deepEqual([err.message, err.wasSent, isUnsure(err)], ['', wasSent, wasSent])
}
const edit = { method: 'PATCH', body: { value: 'A가 적은 것' } } as const

describe('답 읽기', () => {
  test('보통 답', async () => {
    server.answers = [json({ id: 1 })]
    assert.deepEqual(await request('/a'), { id: 1 })
  })

  test('204와 빈 본문은 정상이다', async () => {
    server.answers = [() => new Response(null, { status: 204 }), () => new Response('')]
    assert.equal(await request('/a', { method: 'DELETE' }), undefined)
    assert.equal(await request('/a'), undefined)
  })

  test('본문이 오다가 끊기면 연결하지 못한 것과 같은 실패다', async () => {
    server.answers = [cut()]
    unreachable(await caught(request('/a')))
  })

  test('서버의 답이 아닌 것이 와도 알릴 수 있는 실패다', async () => {
    server.answers = [() => new Response('<html>와이파이 로그인</html>')]
    unreachable(await caught(request('/a')), '서버의 답을 읽지 못했어요')
  })

  test('서버가 준 오류 문구와 코드를 그대로 쓴다', async () => {
    server.answers = [refused(409, 'ROUTINE_NOT_EDITABLE', '지난 루틴은 고칠 수 없어요')]
    const err = (await caught(request('/a', { method: 'PATCH', body: {} }))) as ApiError
    assert.deepEqual([err.status, err.code, err.message], [409, 'ROUTINE_NOT_EDITABLE', '지난 루틴은 고칠 수 없어요'])
    assert.equal(isUnsure(err), false)
  })

  test('오류의 본문이 끊기거나 JSON이 아니어도 상태는 안다', async () => {
    server.answers = [cut(422), () => new Response('<html>', { status: 502 })]
    const cutErr = (await caught(request('/a'))) as ApiError
    assert.deepEqual([cutErr.status, cutErr.code], [422, 'UNKNOWN'])
    assert.equal(isUnsure(cutErr), false)
    const proxyErr = (await caught(request('/a'))) as ApiError
    assert.equal(proxyErr.status, 502)
    assert.ok(isUnsure(proxyErr))
  })
})

describe('그만두기', () => {
  test('취소는 실패로 바꾸지 않는다 — 답을 기다릴 때도, 본문을 받을 때도', async () => {
    for (const answer of [silent, stuckBody]) {
      server.answers = [answer]
      const stop = new AbortController()
      const work = request('/a', { signal: stop.signal })
      setImmediate(() => stop.abort())
      const err = await caught(work)
      assert.ok(err instanceof DOMException)
      assert.equal(err.name, 'AbortError')
    }
  })

  test('시간이 다 되어 그만둔 것은 연결하지 못한 것이다', async () => {
    for (const answer of [silent, stuckBody]) {
      server.answers = [answer]
      const stop = new AbortController()
      const work = request('/a', { signal: stop.signal })
      setImmediate(() => stop.abort(new DOMException('', 'TimeoutError')))
      unreachable(await caught(work))
    }
  })

  test('말하지 않으면 시간 제한도 keepalive도 없다', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    const late = later()
    server.answers = [late.answer, json(1)]
    const slow = request('/a')
    mock.timers.tick(600_000)
    late.give(1)
    assert.equal(await slow, 1)
    await request('/a', { keepalive: true })
    assert.deepEqual(server.sent.map(({ init }) => init.keepalive), [undefined, true])
  })
})

describe('로그인', () => {
  test('만료됐으면 한 번 재발급하고 다시 보낸다', async () => {
    server.answers = [refused(401, 'TOKEN_EXPIRED'), json({ accessToken: NEW }), json({ id: 1 })]
    const login = currentLogin()
    assert.deepEqual(await request('/a', { method: 'PATCH', body: { plannedSets: 4 } }), { id: 1 })
    assert.deepEqual(server.paths(), ['/a', '/auth/refresh', '/a'])
    assert.deepEqual([0, 1, 2].map(server.auth), [`Bearer ${FIRST}`, undefined, `Bearer ${NEW}`])
    assert.equal(server.sent[2].init.body, '{"plannedSets":4}')
    // 토큰만 새것이고 로그인은 그대로다
    assert.equal(currentLogin(), login)
    assert.deepEqual(ends, [])
  })

  test('함께 만료돼도 재발급은 한 번이고, 모두 이어진다', async () => {
    const byToken = (body: string): Answer => ({ headers }) =>
      (headers as Record<string, string>).Authorization === `Bearer ${FIRST}` ? refused(401, 'TOKEN_EXPIRED')() : json(body)()
    const names = Array.from({ length: 20 }, (_, i) => `/${i}`)
    for (const name of names) server.always.set(name, byToken(name))
    server.answers = [json({ accessToken: NEW })]
    assert.deepEqual(await Promise.all(names.map((name) => request(name))), names)
    assert.equal(server.paths().filter((path) => path === '/auth/refresh').length, 1)
  })

  test('못 믿을 토큰이면 재발급하지 않는다', async () => {
    server.answers = [refused(401, 'TOKEN_INVALID')]
    assert.equal(((await caught(request('/a'))) as ApiError).code, 'TOKEN_INVALID')
    assert.equal(server.sent.length, 1)
  })

  test('재발급이 거절되면 로그인이 끝난 것을 한 번 알리고, 기다리던 요청은 모두 끝난다', async () => {
    server.always.set('/auth/refresh', refused(401, 'TOKEN_INVALID'))
    server.answers = [refused(401, 'TOKEN_EXPIRED'), refused(401, 'TOKEN_EXPIRED')]
    const [read, save] = await Promise.all([caught(request('/a')), caught(request('/b', edit))])
    // 서버가 받지 않은 것이라 저장되지 않은 것이 확실하다
    ended(read, false)
    ended(save, false)
    assert.deepEqual(ends, ['expired'])
    assert.equal(currentLogin(), null)
  })

  test('재발급의 답이 끊긴 것은 로그인이 끝난 것이 아니다', async () => {
    server.answers = [refused(401, 'TOKEN_EXPIRED'), cut()]
    unreachable(await caught(request('/a')))
    assert.deepEqual(ends, [])
    // 다음 요청이 다시 재발급한다
    server.answers = [refused(401, 'AUTHENTICATION_REQUIRED'), json({ accessToken: NEW }), json({ id: 1 })]
    assert.deepEqual(await request('/a'), { id: 1 })
  })

  test('누구의 것인지 읽을 수 없는 토큰은 쓰지 않는다', async () => {
    server.answers = [refused(401, 'TOKEN_EXPIRED'), json({ accessToken: 'broken' })]
    unreachable(await caught(request('/a')), '서버의 답을 읽지 못했어요')
    assert.deepEqual(ends, [])
  })

  test('재발급은 보낸 때부터 5초까지만 기다린다. 로그인은 그대로다', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    server.answers = [refused(401, 'TOKEN_EXPIRED'), silent]
    const work = caught(request('/a'))
    for (let i = 0; i < 5; i++) await tick()
    assert.deepEqual(server.paths(), ['/a', '/auth/refresh'])
    mock.timers.tick(4_999)
    await tick()
    assert.equal(server.sent[1].init.signal?.aborted, false)
    mock.timers.tick(1)
    unreachable(await work)
    assert.deepEqual(ends, [])
  })

  test('재발급을 기다리다 그만둬도, 함께 기다리던 요청은 이어진다', async () => {
    const refresh = later()
    server.always.set('/auth/refresh', refresh.answer)
    server.answers = [refused(401, 'TOKEN_EXPIRED'), refused(401, 'TOKEN_EXPIRED'), json('됐다')]
    const stop = new AbortController()
    const edit = request('/edit', { method: 'PATCH', body: {}, signal: stop.signal })
    const other = request('/other')
    for (let i = 0; i < 5; i++) await tick()
    stop.abort(new DOMException('', 'TimeoutError'))
    unreachable(await caught(edit))
    refresh.give({ accessToken: NEW })
    assert.equal(await other, '됐다')
    await tick()
    // 그만둔 수정은 재발급이 끝난 뒤에 나가지 않는다
    assert.deepEqual(server.paths().filter((path) => path === '/edit').length, 1)
  })
})

describe('로그인이 끝났을 때', () => {
  test('로그인 없이 부른 요청은 보내지 않는다 — 쿠키로 되살리면 누구의 것인지 모른다', async () => {
    endLogin('left')
    ended(await caught(request('/a', edit)), false)
    assert.equal(server.sent.length, 0)
  })

  test('읽는 것은 바로 끝나고 요청도 끊는다. 저장은 바로 끝나지만 끊지 않는다', async () => {
    const [read, save] = [later(), later()]
    server.answers = [read.answer, save.answer]
    const [reading, saving] = [caught(request('/read')), caught(request('/save', edit))]
    const login = currentLogin()!
    endLogin('left')
    assert.equal(pendingSaves(login), 'unsure')
    ended(await reading, true)
    ended(await saving, true)
    assert.deepEqual(server.sent.map(({ init }) => init.signal?.aborted), [true, false])
    // 늦은 답이 와도 아무 일이 없다
    save.give({ id: 1 })
    await tick()
    assert.equal(pendingSaves(login), 'none')
  })

  test('기다리던 일이 모두 끝난다 — 로딩을 내리는 정리와 함께 기다리던 것까지', async () => {
    server.answers = [silent, silent, stuckBody, silent]
    let isLoading = true
    const screen = Promise.all([request('/a'), request('/b')]).finally(() => (isLoading = false))
    const others = Promise.allSettled([request('/c'), request('/d', edit)])
    await tick()
    endLogin('expired')
    ended(await caught(screen), true)
    assert.equal(isLoading, false)
    assert.deepEqual((await others).map(({ status }) => status), ['rejected', 'rejected'])
  })

  test('줄 서 있던 일은 차례가 와도 보내지 않는다. 같은 사람이 다시 로그인해 있어도 그렇다', async () => {
    const first = later()
    server.answers = [first.answer]
    const queued = request('/a', edit).catch(() => undefined).then(() => request('/b', edit))
    const bound = boundToLogin(() => request('/c', edit))
    endLogin('left')
    ended(await caught(queued), false)
    startLogin(tokenOf(A, 'again'))
    ended(await caught(bound()), false)
    assert.deepEqual(server.paths(), ['/a'])
  })

  test('쿠키를 바꿀 차례를 기다리는 사이 끝났으면 차례가 와도 보내지 않는다', async () => {
    let give = () => undefined as void
    const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    const locks = {
      request: async (_name: string, _options: object, work: () => Promise<unknown>) => {
        await new Promise<void>((resolve) => (give = resolve))
        return work()
      },
    }
    Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true })
    try {
      const out = caught(request('/auth/logout', { method: 'POST', changesCookie: true }))
      endLogin('expired')
      give()
      await tick()
      ended(await out, false)
      assert.deepEqual(server.paths(), [])
    } finally {
      if (real) Object.defineProperty(globalThis, 'navigator', real)
    }
  })

  test('토큰만 새로 받은 것은 같은 로그인이라 줄 선 일이 이어진다', async () => {
    server.answers = [refused(401, 'TOKEN_EXPIRED'), json({ accessToken: NEW }), json(1), json(2)]
    const queued = boundToLogin(() => request('/b', edit))
    await request('/a', edit)
    assert.equal(await queued(), 2)
  })

  test('만료의 답이 로그인이 끝난 뒤에 오면 재발급도 하지 않는다', async () => {
    const late = later()
    server.answers = [late.answer]
    const saving = caught(request('/a', edit))
    await tick()
    endLogin('left')
    startLogin(tokenOf(A, 'again'))
    late.give({ status: 401, code: 'TOKEN_EXPIRED', message: '' }, 401)
    ended(await saving, true)
    for (let i = 0; i < 5; i++) await tick()
    assert.deepEqual(server.paths(), ['/a'])
  })

  /** 만료의 답을 기다리는 사이 다른 탭에서 {@code happen}이 있었다 */
  const expiredAfter = (happen: () => void) => () => {
    happen()
    return refused(401, 'TOKEN_EXPIRED')()
  }

  test('새로 받은 토큰이 다른 사람의 것이면 다시 보내지 않고, 계정이 바뀐 것을 알린다', async () => {
    server.answers = [expiredAfter(() => noteLogin(B)), json({ accessToken: tokenOf(B) })]
    const login = currentLogin()!
    ended(await caught(request('/a', edit)), false)
    assert.deepEqual(server.paths(), ['/a', '/auth/refresh'])
    assert.deepEqual(ends, ['switched'])
    assert.deepEqual([currentLogin(), accessTokenOf(login)], [null, null])
  })

  test('적어 둔 것이 없는 브라우저에서도, 새로 받은 토큰이 다른 사람의 것이면 쓰지 않는다', async () => {
    server.answers = [refused(401, 'TOKEN_EXPIRED'), json({ accessToken: tokenOf(B) })]
    ended(await caught(request('/a', edit)), false)
    assert.deepEqual([server.paths(), ends], [['/a', '/auth/refresh'], ['switched']])
  })

  test('늦은 답이 되돌려 놓은 쿠키는 받아들이지 않는다 — 앞 사람의 것도, 로그아웃한 사람의 것도. 까닭은 다른 탭에서 한 일이다', async () => {
    for (const [happen, end] of [[() => noteLogin(B), 'switched'], [() => noteLogout(A), 'out']] as const) {
      noteLogin(A)
      startLogin(FIRST)
      ends.length = 0
      server.answers = [expiredAfter(happen), json({ accessToken: NEW })]
      ended(await caught(request('/a', edit)), false)
      assert.deepEqual(ends, [end])
    }
  })

  test('쿠키가 적힌 사람의 것이 아니면 만료된 것이다 — 아무도 로그인을 바꾸지 않았다', async () => {
    noteLogin(A)
    startLogin(FIRST)
    ends.length = 0
    server.answers = [refused(401, 'TOKEN_EXPIRED'), json({ accessToken: tokenOf(B) })]
    ended(await caught(request('/a', edit)), false)
    assert.deepEqual(ends, ['expired'])
  })

  test('다른 탭에서 로그인이 바뀌었으면 보내지 않고 끝낸다 — 나갔거나, 다른 사람이거나, 나갔다 다시 들어왔거나', async () => {
    for (const [happen, end] of [
      [() => noteLogout(A), 'out'],
      [() => noteLogin(B), 'switched'],
      [() => (noteLogout(A), noteLogin(A)), 'again'],
    ] as const) {
      for (const options of [edit, {}]) {
        noteLogin(A)
        startLogin(FIRST)
        ends.length = 0
        happen()
        ended(await caught(request('/a', options)), false)
        assert.deepEqual([server.paths(), ends, currentLogin()], [[], [end], null])
      }
    }
  })

  test('보내기 직전에 바뀐 것을 안 저장도 저장하지 못한 것으로 센다. 읽는 것은 세지 않는다', async () => {
    for (const [options, unsaved] of [[edit, 'unsaved'], [{}, 'none']] as const) {
      noteLogin(A)
      startLogin(FIRST)
      const left: string[] = []
      setLoginEndListener((_, login) => left.push(pendingSaves(login)))
      noteLogout(A)
      await caught(request('/a', options))
      assert.deepEqual(left, [unsaved])
    }
  })

  test('나가지 않은 같은 사람이 다른 탭에서 한 번 더 로그인한 것은 바뀐 것이 아니다', async () => {
    noteLogin(A)
    startLogin(FIRST)
    ends.length = 0
    noteLogin(A)
    server.answers = [json({ id: 1 })]
    assert.deepEqual(await request('/a'), { id: 1 })
    assert.deepEqual(ends, [])
  })

  test('나가는 요청은 나갔다고 적힌 뒤에도 보낸다 — 서버의 로그인을 마저 끝내야 한다', async () => {
    noteLogin(A)
    startLogin(FIRST)
    noteLogout(A)
    server.answers = [json({})]
    await request('/auth/logout', { method: 'POST', changesCookie: true })
    assert.deepEqual(server.paths(), ['/auth/logout'])
  })

  test('재발급을 기다리는 사이 다른 탭에서 나갔으면, 재발급이 거절돼도 만료가 아니라 로그아웃이다', async () => {
    noteLogin(A)
    startLogin(FIRST)
    ends.length = 0
    const gone = () => {
      noteLogout(A)
      return refused(401, 'TOKEN_INVALID')()
    }
    server.answers = [refused(401, 'TOKEN_EXPIRED'), gone]
    ended(await caught(request('/a', edit)), false)
    assert.deepEqual(ends, ['out'])
  })

  test('앞 로그인의 재발급은 끊고, 그 답이 늦게 와도 새 로그인을 바꾸지 않는다 — 성공도 실패도', async () => {
    for (const [body, status] of [[{ accessToken: NEW }, 200], [{ status: 401, code: 'TOKEN_INVALID', message: '' }, 401]] as const) {
      endLogin('left')
      startLogin(FIRST)
      server.sent.length = 0
      const late = later()
      server.answers = [refused(401, 'TOKEN_EXPIRED'), late.answer]
      const saving = caught(request('/a', edit))
      for (let i = 0; i < 5; i++) await tick()
      endLogin('left')
      const again = startLogin(tokenOf(A, 'again'))
      ends.length = 0
      assert.equal(server.sent[1].init.signal?.aborted, true)
      late.give(body, status)
      ended(await saving, false)
      for (let i = 0; i < 5; i++) await tick()
      assert.equal(accessTokenOf(again), tokenOf(A, 'again'))
      assert.deepEqual(ends, [])
    }
  })

  test('로그인하면 진행 중이던 재발급을 그만둔다', async () => {
    server.answers = [refused(401, 'TOKEN_EXPIRED'), silent]
    const work = caught(request('/a'))
    for (let i = 0; i < 5; i++) await tick()
    stopRefresh()
    ended(await work, false)
    assert.equal(server.sent[1].init.signal?.aborted, true)
  })

  test('로그인 없이 하는 요청은 로그인이 끝나도 이어진다', async () => {
    const late = later()
    server.answers = [late.answer]
    const open = request('/open', { anonymous: true })
    endLogin('left')
    late.give('답')
    assert.equal(await open, '답')
  })

  test('요청이 끝나면 로그인에 걸어 둔 것이 남지 않는다', async () => {
    const { ended: signal } = currentLogin()!
    server.answers = [json(1), refused(404, 'RESOURCE_NOT_FOUND'), refused(401, 'TOKEN_EXPIRED'), json({ accessToken: NEW }), json(1)]
    await request('/a')
    await caught(request('/b'))
    await request('/c', edit)
    await tick()
    assert.equal(getEventListeners(signal, 'abort').length, 0)
  })
})

describe('밀린 저장', () => {
  test('없으면 기다리지 않는다. 읽는 것과 저장이 아닌 것은 세지 않는다', async () => {
    server.answers = [silent, silent]
    void caught(request('/read'))
    void caught(request('/open-day', { method: 'POST', isSave: false }))
    const t0 = performance.now()
    await finishSaves(currentLogin()!, 1_000)
    assert.ok(performance.now() - t0 < 200)
    assert.equal(unfinishedSaves(currentLogin()!), 'none')
  })

  test('보낸 것과 그 뒤에 줄 선 것까지 기다린다', async () => {
    const [one, two] = [later(), later()]
    server.answers = [one.answer, two.answer]
    const both = request('/a', edit).then(() => request('/b', edit))
    let isDone = false
    const waiting = finishSaves(currentLogin()!, 1_000).then(() => (isDone = true))
    one.give(1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.deepEqual([isDone, server.sent.length], [false, 2])
    two.give(2)
    await both
    await waiting
    assert.equal(unfinishedSaves(currentLogin()!), 'none')
  })

  test('시간이 지나면 그만 기다린다. 보낸 것은 저장됐는지 모르는 것이다', async () => {
    server.answers = [silent]
    void caught(request('/a', edit))
    await finishSaves(currentLogin()!, 30)
    assert.equal(unfinishedSaves(currentLogin()!), 'unsure')
  })

  test('서버가 받지 않은 것은 저장되지 않은 것이다', async () => {
    server.answers = [refused(401, 'TOKEN_EXPIRED'), silent]
    void caught(request('/a', edit))
    for (let i = 0; i < 5; i++) await tick()
    assert.equal(pendingSaves(currentLogin()!), 'unsaved')
  })

  test('기다리는 동안 실패하면 — 거절은 저장되지 않은 것, 답을 못 받은 것은 모르는 것이다', async () => {
    for (const [answer, expected] of [[refused(400, 'VALIDATION_ERROR'), 'unsaved'], [refused(503, 'X'), 'unsure'], [cut(), 'unsure']] as const) {
      server.answers = [answer]
      const save = caught(request('/a', edit))
      await finishSaves(currentLogin()!, 1_000)
      await save
      assert.equal(unfinishedSaves(currentLogin()!), expected)
    }
  })

  test('차례를 기다리는 것도 아직 하지 못한 저장이다. 앞의 것이 답을 기다리는 중이어도 저장되지 않은 쪽으로 센다', async () => {
    const first = later()
    server.answers = [first.answer, json(2)]
    const queued = request('/a', edit).then(boundToLogin(() => request('/b', edit)))
    const login = currentLogin()!
    assert.equal(pendingSaves(login), 'unsaved')
    first.give(1)
    assert.equal(await queued, 2)
    await tick()
    assert.equal(pendingSaves(login), 'none')
  })

  test('나가기를 기다리는 사이 로그인이 바뀌어 보내지 못한 것은 저장되지 않은 것이다', async () => {
    server.answers = [silent]
    const queued = caught(request('/a', edit).catch(() => undefined).then(boundToLogin(() => request('/b', edit))))
    const login = currentLogin()!
    const waiting = finishSaves(login, 1_000)
    endLogin('switched')
    await waiting
    ended(await queued, false)
    assert.deepEqual([unfinishedSaves(login), server.paths()], ['unsaved', ['/a']])
  })

  test('앞 로그인의 것은 세지 않는다', async () => {
    server.answers = [silent]
    void caught(request('/a', edit))
    endLogin('left')
    startLogin(tokenOf(A, 'again'))
    await finishSaves(currentLogin()!, 1_000)
    assert.equal(unfinishedSaves(currentLogin()!), 'none')
  })

  test('나가기 전에 실패한 것은 다시 세지 않는다 — 그때 이미 알렸다', async () => {
    server.answers = [refused(400, 'VALIDATION_ERROR')]
    await caught(request('/a', edit))
    await finishSaves(currentLogin()!, 1_000)
    assert.equal(unfinishedSaves(currentLogin()!), 'none')
  })
})
