import { toDateKey } from './dates.ts'
import type { Win } from './today.ts'

/**
 * 못 받았을 때 다시 받는 간격. 세 번으로 끝낸다. 첫 번째는 시계 차이 몇 초를, 둘째는 서버가 다시 켜지는 1분 남짓을, 마지막은 시계 차이로 볼
 * 수 있는 5분을 넘긴다.
 */
const RETRY_MS = [10_000, 60_000, 300_000]

interface Job<Data> {
  /** 어느 날의 화면을 받는가. 다음 날이 되면 다시 받지 않는다 — 그날 것은 새로 부른다 */
  day: string
  load: () => Promise<Data>
  /** 받았지만 다시 받아야 하는 답인가(서버가 아직 전날) */
  isLate?: (data: Data, sentAt: number) => boolean
  done: (data: Data, late: boolean) => void
  /** @param silent 화면이 스스로 다시 받다 실패했다. 이미 알린 일이다 */
  failed: (err: unknown, silent: boolean) => void
  retryAfter: (err: unknown) => boolean
}

/**
 * 받고, 못 받았으면 몇 번 더 받는다(결정 기록 D-38). 돌려준 함수를 부르면 그만둔다 — 뒤늦게 온 답도 버린다.
 *
 * <p>정해진 간격으로 세 번, 그리고 연결이 돌아오거나 화면에 돌아올 때. 받고 나면 아무것도 하지 않는다. 화면이 뒤에 있거나 연결이 끊겨 있으면
 * 보내지 않고 돌아올 때까지 기다린다.
 */
export function keepTrying<Data>(win: Win, job: Job<Data>): () => void {
  let stopped = false
  let waiting = false
  let tries = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const attempt = async (silent: boolean) => {
    waiting = false
    clearTimeout(timer)
    const sentAt = Date.now()
    let again: boolean
    try {
      const data = await job.load()
      if (stopped) return
      again = job.isLate?.(data, sentAt) ?? false
      job.done(data, again)
    } catch (err) {
      if (stopped) return
      job.failed(err, silent)
      again = job.retryAfter(err)
    }
    if (!again) return
    waiting = true
    if (tries < RETRY_MS.length) timer = setTimeout(() => resume(true), RETRY_MS[tries++])
  }
  const resume = (silent: boolean) => {
    if (!waiting || win.document.visibilityState !== 'visible' || !win.navigator.onLine) return
    if (toDateKey(new Date()) !== job.day) return
    void attempt(silent)
  }
  const onReturn = () => resume(false)

  win.document.addEventListener('visibilitychange', onReturn)
  win.addEventListener('online', onReturn)
  void attempt(false)
  return () => {
    stopped = true
    clearTimeout(timer)
    win.document.removeEventListener('visibilitychange', onReturn)
    win.removeEventListener('online', onReturn)
  }
}
