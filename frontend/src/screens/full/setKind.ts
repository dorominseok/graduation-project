import type { SetRow } from './sessionPlan.ts'
import type { SetValues } from './setSync.ts'

/**
 * 세트 종류(결정 기록 D-15). 숫자 칸을 눌러 고르고, 번호는 줄 위치 그대로 두고 숫자 색으로만 가른다(사용자 결정).
 * 워밍업은 분석에서 빠지고, 실패 세트는 해낸 횟수의 본세트로 센다.
 */
export type SetKind = 'MAIN' | 'WARMUP' | 'FAIL'

export function kindOf(row: Pick<SetRow, 'isWarmup' | 'targetReps'>): SetKind {
  if (row.isWarmup) return 'WARMUP'
  return row.targetReps != null ? 'FAIL' : 'MAIN'
}

/**
 * 종류를 바꿀 때 고칠 값. 실패로 바꾸면 지금 횟수를 목표로 두고 해낸 횟수는 하나 적게 미리 채운다 — 고쳐 쓰면 된다. 메인으로 돌리면
 * 해낸 횟수는 그대로 둔다.
 *
 * <p>실패로 표시하면 RIR 0이 적용된다(D-44). 적어 둔 RIR은 건드리지 않아서, 일반 세트로 돌아오면 다시 보인다.
 */
export function kindChange(row: SetRow, kind: SetKind): Partial<Omit<SetValues, 'bodyWeightKg'>> | null {
  if (kind === kindOf(row)) return null
  if (kind === 'MAIN') return { isWarmup: false, targetReps: null, toFailure: false }
  if (kind === 'WARMUP') return { isWarmup: true, targetReps: null, toFailure: false }
  const targetReps = Math.max(2, row.reps ?? 0)
  return { isWarmup: false, targetReps, reps: targetReps - 1, toFailure: true }
}
