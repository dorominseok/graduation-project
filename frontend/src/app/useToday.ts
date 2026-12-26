import { useCallback, useEffect, useState } from 'react'
import { toDateKey } from './dates'
import { serverToday, watchDay } from './today'

/**
 * 오늘(YYYY-MM-DD). 화면을 켜 둔 채 날이 바뀌면 1분 안에, 다른 앱에서 돌아왔을 때 바뀌어 있으면 바로 새 날짜가 된다. 같은 날이면 다시
 * 그리지 않는다.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => toDateKey(new Date()))
  useEffect(() => watchDay(window, setToday), [])
  return today
}

/**
 * 서버의 오늘(한국 날짜). 그릴 때마다 지금으로 보고, 켜 둔 채 한국 날짜가 바뀌면 {@link useToday}와 같은 때에 다시 그린다. 기기의 날짜는
 * 그대로여도 된다 — `watchDay`는 날이 바뀐 때가 아니라 볼 때마다 알려 준다.
 *
 * <p>둘째 값을 부르면 바로 다시 본다. 켜 둔 화면은 바뀐 것을 길게 1분 늦게 안다.
 */
export function useServerToday(): [string, () => void] {
  const [, setDay] = useState(serverToday)
  const recheck = useCallback(() => setDay(serverToday()), [])
  useEffect(() => watchDay(window, recheck), [recheck])
  return [serverToday(), recheck]
}
