import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { RestTimerContext } from './rest-timer-context'
import type { RestOrigin } from './rest-timer-context'
import { alertRestEnd, getRestAlert, holdSound, keepScreenOn, primeSound, sleepSound } from '../app/restAlert'
import { clearRestNotification, showRestDone, showResting } from '../app/restNotification'

interface Running {
  /** 끝나는 시각(ms). 남은 시간은 볼 때마다 지금과의 차로 계산한다 */
  endsAt: number
  total: number
  /** 시작한 사용자. 로그아웃하고 다른 계정이 들어오면 보이지 않는다 */
  userId: number | null
  origin: RestOrigin | null
  doneSetId: number | null
}

const STORAGE_KEY = 'rest-timer'
/** "휴식 끝" 띠는 다음 세트를 하거나 닫을 때까지 두고, 아무것도 안 하면 이만큼 뒤에 내린다 */
const DONE_MS = 60_000
/**
 * 끝난 걸 이만큼 넘겨서 알았으면 울리지 않는다 — 화면이 꺼져 있다가 다시 켠 경우다.
 * 늦게 울리면 헷갈리니 "휴식 끝" 띠만 보인다
 */
const LATE_MS = 3_000

function load(): Running | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as Running
    if (saved.endsAt <= Date.now()) return null
    // 이전 판이 남긴 저장값에는 세트 번호가 없다. 휴식을 부른 세트도 없으면 모르는 것으로 둔다
    return {
      ...saved,
      origin: saved.origin?.setNumber ? saved.origin : null,
      doneSetId: Number.isInteger(saved.doneSetId) ? saved.doneSetId : null,
    }
  } catch {
    return null
  }
}

function save(running: Running | null) {
  try {
    if (running) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(running))
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // 저장하지 못해도 이 화면에서는 타이머가 돈다. 새로고침하면 사라질 뿐이다
  }
}

/**
 * 휴식 타이머. 기록 화면 밖에 두어 종목 상세를 보러 가도 계속 돈다.
 *
 * <p>남은 초를 1초마다 빼지 않고 끝나는 시각을 들고 있다. 휴대폰은 화면이 꺼지거나
 * 다른 앱으로 가면 1초 반복을 멈추는데, 돌아와서 시각으로 다시 계산하니 어긋나지 않는다.
 * 새로고침에도 이어지게 이 탭에만 끝나는 시각을 남긴다.
 *
 * <p>끝나면 소리·진동으로 알리고, 쉬는 동안은 화면이 저절로 꺼지지 않게 잡아 둔다(`app/restAlert`).
 * 켜 두었으면 쉬는 동안 앱을 벗어날 때 상단바 알림을 띄우고 끝나면 바꾼다(`app/restNotification`).
 */
export function RestTimerProvider({ userId, children }: { userId: number | null; children: ReactNode }) {
  const [running, setRunning] = useState<Running | null>(load)
  const [now, setNow] = useState(() => Date.now())
  const [done, setDone] = useState(false)
  // "휴식 끝" 띠를 눌러 돌아가고 그 위에서 RIR을 적을 수 있게 끝난 휴식을 잠깐 남긴다
  const [ended, setEnded] = useState<Running | null>(null)

  useEffect(() => {
    save(running)
    if (!running) return
    let finished = false
    const tick = () => {
      if (finished) return
      const current = Date.now()
      if (current >= running.endsAt) {
        finished = true
        const own = running.userId === userId
        setRunning(null)
        setDone(own)
        setEnded(running)
        if (own && document.visibilityState === 'visible' && current - running.endsAt < LATE_MS) alertRestEnd()
        // 앱 밖이면 "휴식 중" 알림을 "휴식 끝"으로 바꾼다. 늦게 알았어도 바꾼다 — 끝난 시각이 지난 "휴식 중"이 남는 것보다 낫다
        if (own && document.visibilityState === 'hidden' && getRestAlert().notify) {
          void showRestDone(running.origin).catch(() => undefined)
        }
      } else {
        setNow(current)
      }
    }
    const timer = window.setInterval(tick, 1000)
    // 1초 반복만 두면 끝 소리가 최대 1초 늦는다. 끝나는 순간에 한 번 더 본다
    const end = window.setTimeout(tick, running.endsAt - Date.now())
    // 화면을 다시 켰을 때 1초를 기다리지 않고 바로 맞춘다
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(end)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [running, userId])

  // 앱 밖에서도 휴식 알림 — 쉬는 중에 앱을 벗어나면 띄우고, 돌아오면 지운다(끝난 뒤 남은 "휴식 끝"도)
  useEffect(() => {
    const mine = running !== null && running.userId === userId ? running : null
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void clearRestNotification().catch(() => undefined)
      } else if (mine && getRestAlert().notify) {
        void showResting(mine.endsAt, mine.origin).catch(() => undefined)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [running, userId])

  // 쉬는 동안만 화면을 켜 두고 소리 장치를 깨워 둔다. 남은 시간을 ±30초 해도 놓았다 잡지 않게 쉬는지 여부에만 묶는다
  const resting = running !== null && running.userId === userId
  useEffect(() => {
    if (!resting) return
    holdSound()
    const release = getRestAlert().keepScreenOn ? keepScreenOn() : null
    return () => {
      release?.()
      sleepSound()
    }
  }, [resting])

  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => setDone(false), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [done])

  const start = useCallback(
    (seconds: number, origin: RestOrigin, doneSetId: number) => {
      const current = Date.now()
      setNow(current)
      setDone(false)
      setRunning({ endsAt: current + seconds * 1000, total: seconds, userId, origin, doneSetId })
    },
    [userId],
  )

  const adjust = useCallback((deltaSeconds: number) => {
    // 휴식 띠 버튼을 누르는 순간이다. 끝 소리를 낼 수 있게 깨워 둔다(아이폰)
    primeSound()
    const current = Date.now()
    setNow(current)
    setRunning((prev) => {
      if (!prev) return prev
      const left = Math.max(1000, prev.endsAt - current + deltaSeconds * 1000)
      return { ...prev, endsAt: current + left, total: Math.max(prev.total, Math.ceil(left / 1000)) }
    })
  }, [])

  const skip = useCallback(() => setRunning(null), [])
  const dismiss = useCallback(() => setDone(false), [])
  const unlink = useCallback(() => setRunning((prev) => prev && { ...prev, doneSetId: null }), [])

  const mine = running !== null && running.userId === userId ? running : null
  const left = mine ? Math.max(1, Math.ceil((mine.endsAt - now) / 1000)) : 0
  const shown = mine ?? (done ? ended : null)
  const origin = shown?.origin ?? null
  const doneSetId = shown?.doneSetId ?? null
  const value = useMemo(
    () => ({ rest: mine ? { left, total: mine.total } : null, done, origin, doneSetId, start, adjust, skip, dismiss, unlink }),
    [mine, left, done, origin, doneSetId, start, adjust, skip, dismiss, unlink],
  )

  return <RestTimerContext value={value}>{children}</RestTimerContext>
}
