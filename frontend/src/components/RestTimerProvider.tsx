import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import type { ReactNode } from 'react'
import { RestTimerContext } from './rest-timer-context'
import type { RestOrigin } from './rest-timer-context'
import { adjusted, dismissed, expired, finished, restOf, restoreRest, skipped, started, unlinked } from './restState'
import type { Rest, RestChange, RestState } from './restState'
import { alertRestEnd, getRestAlert, holdSound, keepScreenOn, primeSound, sleepSound } from '../app/restAlert'
import { clearRestNotification, showRestDone, showResting } from '../app/restNotification'

const STORAGE_KEY = 'rest-timer'
/** "휴식 끝" 띠는 다음 세트를 하거나 닫을 때까지 두고, 아무것도 안 하면 이만큼 뒤에 내린다 */
const DONE_MS = 60_000
/**
 * 끝난 걸 이만큼 넘겨서 알았으면 울리지 않는다 — 화면이 꺼져 있다가 다시 켠 경우다.
 * 늦게 울리면 헷갈리니 "휴식 끝" 띠만 보인다
 */
const LATE_MS = 3_000

function load(): Rest | null {
  try {
    return restoreRest(sessionStorage.getItem(STORAGE_KEY), Date.now())
  } catch {
    return null
  }
}

function save(running: Rest | null) {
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
 *
 * <p>로그아웃해도 이 자리는 그대로 있다. 누구의 휴식인지는 `restState`가 가린다 — 아래에서 화면·소리·알림에 쓰는 것은 지금 로그인한
 * 사람의 것({@code mine})뿐이고, 바꿀 때는 부른 사람과 지금 사람을 함께 넘긴다.
 */
export function RestTimerProvider({ userId, children }: { userId: number | null; children: ReactNode }) {
  // 바꾸는 것은 다시 그릴 때 적용된다. 그때 로그인해 있는 사람을 보므로, 바꾸라고 한 뒤에 사람이 바뀌었어도 어긋나지 않는다
  const [state, change] = useReducer(
    (state: RestState, apply: RestChange) => apply(state, userId),
    null,
    (): RestState => ({ running: load(), ended: null }),
  )
  const { running, ended } = state
  const mine = restOf(state, userId)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    save(running)
    if (!running) return
    const own = mine.running !== null
    let isOver = false
    const tick = () => {
      if (isOver) return
      const current = Date.now()
      if (current >= running.endsAt) {
        isOver = true
        change((state, signedIn) => finished(state, running, signedIn))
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
  }, [running, mine.running])

  // 앱 밖에서도 휴식 알림 — 쉬는 중에 앱을 벗어나면 띄우고, 돌아오면 지운다(끝난 뒤 남은 "휴식 끝"도)
  useEffect(() => {
    const rest = mine.running
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void clearRestNotification().catch(() => undefined)
      } else if (rest && getRestAlert().notify) {
        void showResting(rest.endsAt, rest.origin).catch(() => undefined)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [mine.running])

  // 앱이 뒤에 있다가 꺼지면 띄운 알림이 남는다. 새로 열었거나 사람이 바뀌었을 때도 지운다 — 앞 사람의 종목 이름과 갈 곳이 적혀 있다
  useEffect(() => {
    if (document.visibilityState === 'visible') void clearRestNotification().catch(() => undefined)
  }, [userId])

  // 쉬는 동안만 화면을 켜 두고 소리 장치를 깨워 둔다. 남은 시간을 ±30초 해도 놓았다 잡지 않게 쉬는지 여부에만 묶는다
  const resting = mine.running !== null
  useEffect(() => {
    if (!resting) return
    holdSound()
    const release = getRestAlert().keepScreenOn ? keepScreenOn() : null
    return () => {
      release?.()
      sleepSound()
    }
  }, [resting])

  // 보는 사람이 없는 동안에도 센다
  useEffect(() => {
    if (!ended) return
    const timer = window.setTimeout(() => change((state) => expired(state, ended)), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [ended])

  const start = useCallback(
    (seconds: number, origin: RestOrigin, doneSetId: number) => {
      const current = Date.now()
      setNow(current)
      const rest = { endsAt: current + seconds * 1000, total: seconds, userId, origin, doneSetId }
      change((state, signedIn) => started(state, rest, signedIn))
    },
    [userId],
  )

  const adjust = useCallback(
    (deltaSeconds: number) => {
      // 휴식 띠 버튼을 누르는 순간이다. 끝 소리를 낼 수 있게 깨워 둔다(아이폰)
      primeSound()
      const current = Date.now()
      setNow(current)
      change((state) => adjusted(state, userId, current, deltaSeconds))
    },
    [userId],
  )

  const skip = useCallback(() => change((state) => skipped(state, userId)), [userId])
  const dismiss = useCallback(() => change((state) => dismissed(state, userId)), [userId])
  const unlink = useCallback(() => change((state) => unlinked(state, userId)), [userId])

  const total = mine.running?.total ?? null
  const left = mine.running ? Math.max(1, Math.ceil((mine.running.endsAt - now) / 1000)) : 0
  const done = mine.ended !== null
  const shown = mine.running ?? mine.ended
  const origin = shown?.origin ?? null
  const doneSetId = shown?.doneSetId ?? null
  const value = useMemo(
    () => ({ rest: total === null ? null : { left, total }, done, origin, doneSetId, start, adjust, skip, dismiss, unlink }),
    [total, left, done, origin, doneSetId, start, adjust, skip, dismiss, unlink],
  )

  return <RestTimerContext value={value}>{children}</RestTimerContext>
}
