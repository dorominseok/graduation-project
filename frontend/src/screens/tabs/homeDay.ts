import type { Routine, SessionSummary } from '../../api/types'

/**
 * 홈이 어느 날의 것을 보이고 있는지(결정 기록 D-38). 숫자와 루틴은 각자 기준일을 들고 다닌다 — 기준일이 오늘이 아니면 화면은 "오늘"·"이번 주"
 * 대신 날짜로 적는다. React를 모른다. `npm test`가 Node로 바로 읽는다.
 */

export interface Counts {
  /** 이 숫자들의 기준일 */
  day: string
  month: number
  total: number
  week: SessionSummary[]
  /** 가장 최근에 운동한 날 둘. 누적을 세는 요청에서 같이 받는다 */
  recent: SessionSummary[]
}

export interface DayRoutine {
  day: string
  /** 그날 루틴. null은 받지 않음, undefined는 못 읽음 */
  value: Routine | null | undefined
}

/** 화면에 그리는 횟수와 루틴 */
export interface Shown {
  counts: Counts
  routine: DayRoutine
}

interface Loaded {
  counts: Counts | null
  /** 횟수를 못 받은 날. 뒤에 받으면 `counts.day`가 이 날이 된다 */
  countsLostOn: string | null
  routine: DayRoutine | null
}

/**
 * 새로 받은 것으로 화면을 바꿀지. 횟수와 루틴이 둘 다 끝나야 한 번에 바꾼다.
 *
 * <p>횟수만 못 받았으면 루틴은 새 날의 것으로 바꾸고 횟수는 전날 것을 둔다. 둘 다 못 받았으면 그대로 둔다.
 */
export function nextShown(day: string, shown: Shown | null, { counts, countsLostOn, routine }: Loaded): Shown | null {
  if (!counts || routine?.day !== day) return shown
  const routineOnly = countsLostOn === day && routine.value !== undefined
  if (counts.day !== day && !routineOnly) return shown
  return shown?.counts === counts && shown.routine === routine ? shown : { counts, routine }
}

/** 오늘 카드의 루틴. 답하던 루틴이 있으면 답이 끝날 때까지 그것이다. 새로 받은 것이 같은 루틴이면 새것을 쓴다 */
export function heroRoutine(shown: Shown, replying: DayRoutine | null): DayRoutine {
  return replying && replying.value?.id !== shown.routine.value?.id ? replying : shown.routine
}

/** 답을 받아 적는다. 그사이 다른 루틴으로 바뀌었으면 건드리지 않는다 */
export function withAnswer(routine: DayRoutine, answered: Routine): DayRoutine {
  return routine.value?.id === answered.id ? { ...routine, value: answered } : routine
}
