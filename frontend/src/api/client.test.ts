import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { request, setAuthExpiredListener } from './client.ts'
import { ApiError, isUnsure } from './errors.ts'
import { getAccessToken, setAccessToken } from './tokenStore.ts'

/** 답을 시험이 정하는 가짜 fetch. 보낸 것을 순서대로 남긴다 */
type Answer = (init: RequestInit) => Response | Promise<Response>
const realFetch = globalThis.fetch
let sent: { path: string; init: RequestInit }[]
let answers: Answer[]

beforeEach(() => {
  sent = []
  answers = []
  setAccessToken('처음')
  globalThis.fetch = (async (path: string, init: RequestInit) => {
    sent.push({ path: path.replace('/api/v1', ''), init })
    const answer = answers.shift()
    if (!answer) throw new Error(`답을 정하지 않은 요청 ${path}`)
    return answer(init)
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  setAuthExpiredListener(null)
})

const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status })
const refused = (status: number, code: string, message = '안 돼요') => json({ status, code, message }, status)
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
/** 답이 오지 않는다 */
const silent: Answer = ({ signal }) =>
  new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason))
  })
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
const auth = (i: number) => (sent[i].init.headers as Record<string, string>).Authorization

describe('답 읽기', () => {
  test('보통 답', async () => {
    answers = [json({ id: 1 })]
    assert.deepEqual(await request('/a'), { id: 1 })
  })

  test('204와 빈 본문은 정상이다', async () => {
    answers = [() => new Response(null, { status: 204 }), () => new Response('')]
    assert.equal(await request('/a', { method: 'DELETE' }), undefined)
    assert.equal(await request('/a'), undefined)
  })

  test('본문이 오다가 끊기면 연결하지 못한 것과 같은 실패다', async () => {
    answers = [cut()]
    unreachable(await caught(request('/a')))
  })

  test('서버의 답이 아닌 것이 와도 알릴 수 있는 실패다', async () => {
    answers = [() => new Response('<html>와이파이 로그인</html>')]
    unreachable(await caught(request('/a')), '서버의 답을 읽지 못했어요')
  })

  test('서버가 준 오류 문구와 코드를 그대로 쓴다', async () => {
    answers = [refused(409, 'ROUTINE_NOT_EDITABLE', '지난 루틴은 고칠 수 없어요')]
    const err = (await caught(request('/a', { method: 'PATCH', body: {} }))) as ApiError
    assert.deepEqual([err.status, err.code, err.message], [409, 'ROUTINE_NOT_EDITABLE', '지난 루틴은 고칠 수 없어요'])
    assert.equal(isUnsure(err), false)
  })

  test('오류의 본문이 끊기거나 JSON이 아니어도 상태는 안다', async () => {
    answers = [cut(422), () => new Response('<html>', { status: 502 })]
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
      answers = [answer]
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
      answers = [answer]
      const stop = new AbortController()
      const work = request('/a', { signal: stop.signal })
      setImmediate(() => stop.abort(new DOMException('', 'TimeoutError')))
      unreachable(await caught(work))
    }
  })

  test('말하지 않으면 시간 제한도 keepalive도 없다', async () => {
    answers = [json(1), json(1)]
    await request('/a')
    await request('/a', { keepalive: true })
    assert.deepEqual([sent[0].init.signal, sent[0].init.keepalive], [undefined, undefined])
    assert.equal(sent[1].init.keepalive, true)
  })
})

describe('로그인', () => {
  test('만료됐으면 한 번 재발급하고 다시 보낸다', async () => {
    answers = [refused(401, 'TOKEN_EXPIRED'), json({ accessToken: '새것' }), json({ id: 1 })]
    assert.deepEqual(await request('/a', { method: 'PATCH', body: { plannedSets: 4 } }), { id: 1 })
    assert.deepEqual(sent.map((s) => s.path), ['/a', '/auth/refresh', '/a'])
    assert.deepEqual([auth(0), auth(1), auth(2)], ['Bearer 처음', undefined, 'Bearer 새것'])
    assert.equal(sent[2].init.body, '{"plannedSets":4}')
  })

  test('함께 만료돼도 재발급은 한 번이다', async () => {
    const bodies = new Map([['/a', 'A'], ['/b', 'B']])
    let refreshed = 0
    globalThis.fetch = (async (path: string, init: RequestInit) => {
      const at = path.replace('/api/v1', '')
      if (at === '/auth/refresh') return json({ accessToken: `새것${++refreshed}` })()
      const token = (init.headers as Record<string, string>).Authorization
      return token === 'Bearer 처음' ? refused(401, 'TOKEN_EXPIRED')() : json(bodies.get(at))()
    }) as typeof fetch
    assert.deepEqual(await Promise.all([request('/a'), request('/b')]), ['A', 'B'])
    assert.equal(refreshed, 1)
  })

  test('못 믿을 토큰이면 재발급하지 않는다', async () => {
    answers = [refused(401, 'TOKEN_INVALID')]
    assert.equal(((await caught(request('/a'))) as ApiError).code, 'TOKEN_INVALID')
    assert.equal(sent.length, 1)
  })

  test('재발급이 거절되면 로그인이 끝난 것을 알린다', async () => {
    let expired = 0
    setAuthExpiredListener(() => expired++)
    answers = [refused(401, 'TOKEN_EXPIRED'), refused(401, 'TOKEN_INVALID')]
    assert.equal(((await caught(request('/a'))) as ApiError).status, 401)
    assert.equal(expired, 1)
    assert.equal(getAccessToken(), null)
  })

  test('재발급의 답이 끊긴 것은 로그인이 끝난 것이 아니다', async () => {
    let expired = 0
    setAuthExpiredListener(() => expired++)
    answers = [refused(401, 'TOKEN_EXPIRED'), cut()]
    unreachable(await caught(request('/a')))
    assert.equal(expired, 0)
    // 다음 요청이 다시 재발급한다
    answers = [refused(401, 'AUTHENTICATION_REQUIRED'), json({ accessToken: '새것' }), json({ id: 1 })]
    assert.deepEqual(await request('/a'), { id: 1 })
  })

  test('재발급을 기다리다 그만둬도, 함께 기다리던 요청은 이어진다', async () => {
    let answerRefresh!: (res: Response) => void
    globalThis.fetch = (async (path: string, init: RequestInit) => {
      sent.push({ path: path.replace('/api/v1', ''), init })
      if (path.endsWith('/auth/refresh')) return new Promise<Response>((resolve) => (answerRefresh = resolve))
      const token = (init.headers as Record<string, string>).Authorization
      return token === 'Bearer 처음' ? refused(401, 'TOKEN_EXPIRED')() : json('됐다')()
    }) as typeof fetch
    const stop = new AbortController()
    const edit = request('/edit', { method: 'PATCH', body: {}, signal: stop.signal })
    const other = request('/other')
    await new Promise((resolve) => setImmediate(resolve))
    stop.abort(new DOMException('', 'TimeoutError'))
    unreachable(await caught(edit))
    answerRefresh(json({ accessToken: '새것' })())
    assert.equal(await other, '됐다')
    // 그만둔 수정은 재발급이 끝난 뒤에 나가지 않는다
    assert.deepEqual(sent.filter((s) => s.path === '/edit').length, 1)
  })
})
