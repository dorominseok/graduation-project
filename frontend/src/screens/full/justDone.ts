import { recentSets } from './bodyWeight.ts'
import type { ExerciseCard } from './sessionPlan.ts'

/**
 * 방금 완료한 세트가 어느 것인지(결정 기록 D-45). 기록 화면은 그 세트에만 "+ RIR"을 보인다.
 *
 * <p>사용자가 마지막으로 완료를 누른 세트다. 줄 번호나 답이 온 순서로 가리지 않는다 — 앞 요청의 답이 늦게 와도 나중에 누른 것이
 * 방금 한 것이다. 이 화면에서 아직 누른 것이 없을 때만(처음 열기·새로고침) 저장된 시각으로 고른다.
 */
export interface LastDone {
  recordId: number
  /** 체크를 풀거나 지웠으면 null. 그 앞의 세트가 방금 한 것이 되지는 않는다 */
  clientSetId: string | null
  /** 완료를 누른 순서 */
  order: number
}

/**
 * 완료를 누른 순서. 화면 밖에 하나만 둔다 — 화면을 나갔다 온 사이에 앞에서 보낸 답이 늦게 오면 저장된 순서가 누른 순서와 뒤집힌다.
 */
export class DoneOrder {
  private pressed = 0
  private saved = 0

  /** 완료를 눌렀다 */
  press(): number {
    this.pressed += 1
    return this.pressed
  }

  /** 그 세트가 저장됐다. 나중에 누른 세트가 먼저 저장돼 있으면 false — 지금의 휴식은 그 세트의 것이라 건드리지 않는다 */
  save(order: number): boolean {
    if (order < this.saved) return false
    this.saved = order
    return true
  }
}

/** 완료한 것이 저장됐다. 더 나중에 누른 것이 있으면 그것이 그대로 마지막이다 */
export function afterDone(last: LastDone | null, done: LastDone): LastDone {
  return last !== null && last.order > done.order ? last : done
}

/**
 * 세트가 없어졌다(체크를 풀었거나 지웠다). 방금 한 세트였으면 이제 방금 한 세트는 없다.
 *
 * @param shown 이 화면에서 누른 것이 없을 때 방금 한 세트로 보이던 것({@link justDoneOf})
 */
export function afterRemoved(last: LastDone | null, recordId: number, shown: string | null, removed: string[]): LastDone | null {
  const justDone = last?.recordId === recordId ? last.clientSetId : shown
  if (justDone === null || !removed.includes(justDone)) return last
  return { recordId, clientSetId: null, order: last?.order ?? 0 }
}

/**
 * 방금 완료한 세트의 번호. 없으면 null.
 *
 * <p>누른 것이 없으면 지금부터 거슬러 30분 안 간격으로 이어지는 세트({@link recentSets}) 가운데 가장 나중에 저장된 것이다. 시각이
 * 같으면 서버 번호가 큰 쪽이 나중이다. 지난 기록과 가져온 세트에는 없다. RIR을 두지 않는 세트여도 그대로 돌려준다 — 그 앞 세트를
 * 대신 내세우지 않게, 보일지는 부르는 쪽이 그 세트로 정한다.
 */
export function justDoneOf(
  record: { id: number; performedOn: string },
  cards: ExerciseCard[],
  last: LastDone | null,
  now: Date,
): string | null {
  if (last?.recordId === record.id) return last.clientSetId
  const saved = cards.flatMap((card) => card.rows).flatMap(({ clientSetId, recordedAt, savedId }) =>
    savedId !== null && recordedAt !== null ? [{ clientSetId, recordedAt, savedId }] : [],
  )
  const [first, ...rest] = recentSets({ performedOn: record.performedOn, exercises: [{ sets: saved }] }, now)
  if (!first) return null
  const tied = new Set([first, ...rest].filter((set) => set.time === first.time).map((set) => set.clientSetId))
  return saved.filter((set) => tied.has(set.clientSetId)).sort((a, b) => b.savedId - a.savedId)[0].clientSetId
}
