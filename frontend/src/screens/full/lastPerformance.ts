import { exerciseApi, isApiError } from '../../api'
import type { LastPerformance } from '../../api'

/** 직전 기록(GTG 카드면 지난 GTG). 프리필은 편의 기능이라 못 읽어도 기록은 계속할 수 있어야 한다 */
export async function lastPerformanceOf(exerciseId: number, gtg = false): Promise<LastPerformance | null> {
  try {
    return await exerciseApi.getLastPerformance(exerciseId, gtg)
  } catch (err) {
    if (!isApiError(err)) throw err
    return null
  }
}
