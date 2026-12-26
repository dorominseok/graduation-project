import { useEffect, useState } from 'react'
import { toDateKey } from './dates'
import { watchDay } from './today'

/**
 * 오늘(YYYY-MM-DD). 화면을 켜 둔 채 날이 바뀌면 1분 안에, 다른 앱에서 돌아왔을 때 바뀌어 있으면 바로 새 날짜가 된다. 같은 날이면 다시
 * 그리지 않는다.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => toDateKey(new Date()))
  useEffect(() => watchDay(window, setToday), [])
  return today
}
