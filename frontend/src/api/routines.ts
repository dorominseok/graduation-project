/**
 * 오늘의 루틴.
 *
 * 하루에 루틴은 하나다. 다시 만들기가 없어 `createToday`를 두 번 불러도 같은 루틴이 온다 —
 * 마음에 안 들면 후보정(교체·세트·빼기)으로 고친다.
 */

import { request } from './client.ts'
import type { RequestOptions } from './client.ts'
import { unreadableAnswer } from './errors.ts'
import type {
  Routine,
  RoutineAlternative,
  RoutineFeedbackRequest,
  RoutineItem,
  UpdateRoutineItemRequest,
} from './types'

/**
 * 루틴이 와야 하는 요청. 200인데 본문이 비었거나 다른 것이 오면 서버가 처리했는지 알 수 없다 — 답을 못 받은 것과 같은 실패로 올려, 부르는
 * 쪽이 저장됐다고 하지 않고 다시 읽어 보게 한다. 빈 답이 정상인 요청(204)은 이것을 쓰지 않는다.
 */
async function requestRoutine(path: string, options?: RequestOptions, routineId?: number): Promise<Routine> {
  const answer = await request<unknown>(path, options)
  if (isRoutine(answer) && (routineId === undefined || answer.id === routineId)) return answer
  throw unreadableAnswer()
}

/** 무엇이 저장됐는지 가르고 화면을 그리는 데 없으면 안 되는 것만 본다. 설명 같은 것까지 보면 서버가 칸을 바꿀 때마다 막힌다 */
function isRoutine(answer: unknown): answer is Routine {
  const routine = answer as Partial<Routine> | null | undefined
  return (
    typeof routine?.id === 'number' &&
    typeof routine.routineDate === 'string' &&
    Array.isArray(routine.items) &&
    routine.items.every(
      (item: Partial<RoutineItem> | null) =>
        typeof item?.id === 'number' &&
        typeof item.exerciseId === 'number' &&
        typeof item.plannedSets === 'number' &&
        typeof item.removed === 'boolean',
    )
  )
}

/** 오늘 루틴을 만든다. 이미 있으면 그 루틴이 온다(201·200 모두 본문은 같다). */
export function createToday(): Promise<Routine> {
  return requestRoutine('/routines/today', { method: 'POST' })
}

/** 오늘 루틴. 아직 받지 않았으면 null. */
export async function getToday(): Promise<Routine | null> {
  return (await request<Routine | undefined>('/routines/today')) ?? null
}

/** 만족도를 물을 지난 루틴. 루틴 부위를 체크했고 아직 답하지 않은 가장 최근 하나. */
export async function getFeedbackPending(): Promise<Routine | null> {
  return (await request<Routine | undefined>('/routines/feedback-pending')) ?? null
}

export function get(routineId: number, signal?: AbortSignal): Promise<Routine> {
  return requestRoutine(`/routines/${routineId}`, { signal }, routineId)
}

/** 루틴을 고치는 요청을 어떻게 보낼지 */
export type EditOptions = Pick<RequestOptions, 'signal' | 'keepalive'>

/** 같은 부위 종목으로만 바꿀 수 있다. 지난 루틴은 고칠 수 없다. 겹쳐 보내지 않게 화면은 `app/routineSaving`을 거쳐 부른다. */
export function updateItem(
  routineId: number,
  itemId: number,
  body: UpdateRoutineItemRequest,
  options?: EditOptions,
): Promise<Routine> {
  return requestRoutine(`/routines/${routineId}/items/${itemId}`, { ...options, method: 'PATCH', body }, routineId)
}

/** 빼기. 지우지 않고 `removed`로 남는다. 확인한 종목이 그사이 바뀌었으면 빼지 않고 409(ROUTINE_ITEM_CHANGED). */
export function removeItem(
  routineId: number,
  itemId: number,
  expectedExerciseId: number,
  options?: EditOptions,
): Promise<Routine> {
  const path = `/routines/${routineId}/items/${itemId}?expectedExerciseId=${expectedExerciseId}`
  return requestRoutine(path, { ...options, method: 'DELETE' }, routineId)
}

export function getAlternatives(routineId: number, itemId: number): Promise<RoutineAlternative[]> {
  return request<RoutineAlternative[]>(`/routines/${routineId}/items/${itemId}/alternatives`)
}

/** 루틴당 한 번. 이미 답했거나 건너뛰었으면 409(ROUTINE_FEEDBACK_EXISTS). */
export function sendFeedback(routineId: number, body: RoutineFeedbackRequest): Promise<Routine> {
  return requestRoutine(`/routines/${routineId}/feedback`, { method: 'PUT', body }, routineId)
}
