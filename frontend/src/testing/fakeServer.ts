/** 자동 테스트가 쓰는 가짜 서버. 답은 시험이 정하고 보낸 것을 순서대로 남긴다 */

export type Answer = (init: RequestInit) => Response | Promise<Response>

export interface FakeServer {
  sent: { path: string; init: RequestInit }[]
  /** 순서대로 쓴다. 다 쓰고 또 오면 실패한다 */
  answers: Answer[]
  /** 이 주소의 답은 순서와 상관없이 이것이다 */
  always: Map<string, Answer>
  paths: () => string[]
  auth: (i: number) => string | undefined
  close: () => void
}

export function openServer(): FakeServer {
  const real = globalThis.fetch
  const server: FakeServer = {
    sent: [],
    answers: [],
    always: new Map(),
    paths: () => server.sent.map(({ path }) => path),
    auth: (i) => (server.sent[i].init.headers as Record<string, string>).Authorization,
    close: () => {
      globalThis.fetch = real
    },
  }
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    // 진짜 fetch처럼, 이미 그만뒀으면 보내지 않는다
    init.signal?.throwIfAborted()
    const path = url.replace('/api/v1', '')
    server.sent.push({ path, init })
    const answer = server.always.get(path) ?? server.answers.shift()
    if (!answer) throw new Error(`답을 정하지 않은 요청 ${path}`)
    return answer(init)
  }) as typeof fetch
  return server
}

/** 누구의 것인지({@code sub})만 있는 토큰 */
export const tokenOf = (userId: number, name = '') => `head.${btoa(JSON.stringify({ sub: String(userId), name }))}.sign`

export const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status })
export const refused = (status: number, code: string, message = '안 돼요') => json({ status, code, message }, status)

/** 답이 오지 않는다. 신호가 오면 그 까닭으로 끊긴다 */
export const silent: Answer = ({ signal }) =>
  new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason))
  })

/** 답을 시험이 나중에 준다. 신호가 오면 끊긴다 */
export function later() {
  let give!: (res: Response) => void
  const answer: Answer = ({ signal }) =>
    new Promise((resolve, reject) => {
      give = resolve
      signal?.addEventListener('abort', () => reject(signal.reason))
    })
  return { answer, give: (body: unknown, status = 200) => give(json(body, status)()) }
}

/** 밀린 것이 나갈 틈을 준다 */
export const tick = () => new Promise((resolve) => setImmediate(resolve))

/** 가짜 저장소. Node에는 브라우저의 저장소가 없다 */
export function fakeStorage(): Storage {
  const values = new Map<string, string>()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, String(value)),
    removeItem: (key) => void values.delete(key),
    clear: () => values.clear(),
    key: (i) => [...values.keys()][i] ?? null,
    get length() {
      return values.size
    },
  }
}
