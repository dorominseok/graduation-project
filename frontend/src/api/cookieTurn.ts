/**
 * 리프레시 쿠키를 바꾸는 요청(로그인 · 로그아웃 · 재발급)의 차례. 쿠키는 이 브라우저의 모든 탭이 함께 써서, 겹쳐 보내면 먼저 보내고 늦게
 * 온 답이 새 쿠키를 옛것으로 되돌린다. Web Locks로 모든 탭이 하나씩 보낸다.
 *
 * <p>**이것만 믿지 않는다.** 잠금이 없는 브라우저이거나 차례를 오래 기다려도 오지 않으면 그냥 보낸다. 그래도 섞이지 않는 것은 받은 토큰이
 * 누구의 것인지 보기 때문이고(`client.ts`), 되돌아온 쿠키를 받아들이지 않는 것은 누가 로그인했는지 적어 두기 때문이다(`loginRecord.ts`).
 */

const NAME = 'balancefit-login'

/**
 * 한 요청이 차례를 쥐는 가장 긴 시간. 답이 이보다 늦으면 차례부터 넘긴다 — 한 탭의 막힌 요청이 다른 탭을 세우지 않게. 재발급은 이 안에
 * 답이 없으면 그만두므로(`client.ts`) 차례를 넘긴 뒤에 쿠키를 바꾸지 않는다.
 */
export const HOLD_LIMIT_MS = 5_000
/** 차례를 기다리는 가장 긴 시간. 앞의 하나가 끝까지 쥐는 것은 기다릴 수 있게 조금 더 길다 */
export const WAIT_LIMIT_MS = 5_500

/** 차례가 오면 보낸다. 차례를 못 받아도 보낸다. 한 번만 보낸다 */
export async function inTurn<T>(send: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks
  if (!locks) return send()

  let sending: Promise<T> | null = null
  const wait = new AbortController()
  const waitTimer = setTimeout(() => wait.abort(), WAIT_LIMIT_MS)
  const turn = locks.request(NAME, { signal: wait.signal }, async () => {
    clearTimeout(waitTimer)
    sending = send()
    await atMost(HOLD_LIMIT_MS, sending)
  })
  // 기다리다 그만뒀거나 잠금을 쓸 수 없는 곳이다(저장소가 막힌 브라우저 등)
  await turn.catch(() => undefined)
  clearTimeout(waitTimer)
  return sending ?? send()
}

/** 끝나거나 실패할 때까지, 길어도 그만큼만 기다린다 */
export function atMost(limitMs: number, work: Promise<unknown>): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, limitMs)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    work.then(done, done)
  })
}
