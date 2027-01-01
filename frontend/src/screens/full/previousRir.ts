import type { LastPerformance, WorkoutSession } from '../../api/types'
import { acceptsRir, isRir } from './rir.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'

const workingSets = <T extends { isWarmup: boolean }>(sets: T[]): T[] => sets.filter((set) => !set.isWarmup)

/**
 * 직전 운동의 같은 순서 세트에 적은 RIR(결정 기록 D-47). 참고로 보이기만 하는 값이다. 줄({@link SetRow})에 넣지 않아서 저장하는 쪽은 이
 * 값을 모른다.
 *
 * <p>가장 최근 날의 마지막 회차 하나만 본다. 계획을 채운 기록과 같아서 무게 · 횟수와 RIR이 같은 세트에서 온다. 워밍업을 빼고 본세트의
 * 순서로 맞추고, 짝이 없거나 그 세트에 RIR이 없으면 없는 것이다. 더 옛날 기록을 찾거나 마지막 세트를 되풀이하지 않는다.
 *
 * @param last 서버가 준 직전 기록. 오늘보다 앞선 것이라, 지난 날의 기록을 열었으면 그 기록 자신이거나 더 뒤의 것일 수 있다
 * @param record 지금 열어 둔 기록
 */
export function previousRirOf(
  last: LastPerformance | null | undefined,
  record: Pick<WorkoutSession, 'performedOn'>,
  card: ExerciseCard,
  row: SetRow,
): number | null {
  if (!last || last.performedOn >= record.performedOn || !acceptsRir(card)) return null
  const rir = workingSets(last.sets)[workingSets(card.rows).indexOf(row)]?.effectiveRir
  return isRir(rir) ? rir : null
}
