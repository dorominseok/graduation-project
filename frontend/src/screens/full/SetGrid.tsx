import type { MeasureType } from '../../api'
import { isRir, rirLabel } from './rir'
import { setLabels, trimNumber } from './setFormat'
import styles from './setGrid.module.css'

export interface GridSet {
  weightKg: number | null
  reps: number | null
  durationSec: number | null
  isWarmup: boolean
  /** 실패 세트의 목표 횟수. 있으면 빨간 "9/10회" */
  targetReps?: number | null
  /** 세트에 적용되는 RIR(서버가 계산). 모르면 null이고 0과 다르다 */
  effectiveRir?: number | null
}

/**
 * 세트 칸 — "1세트 / 40kg / 10회"를 한 줄에 다섯 칸씩. 그룹 멤버 기록과 종목 기록이 같이 쓴다.
 *
 * <p>워밍업은 번호를 매기지 않는다. 본세트만 볼륨에 들어가는 것과 같은 기준이다. 실패 세트는 해낸 횟수의
 * 본세트라 번호를 매기고, 빨간 "9/10회"(해낸 횟수/목표)로 보인다(결정 기록 D-15).
 *
 * <p>RIR은 {@code showRir}을 켠 곳, 곧 내 기록을 나만 보는 화면에서만 횟수 아래에 적는다(결정 기록 D-49). 적지 않은 세트에는 빈 줄도 두지
 * 않아서, 하나도 없으면 전과 같은 모양이다. 그룹과 저장할 이미지에서는 켜지 않는다.
 */
export function SetGrid({ measureType, sets, showRir = false }: { measureType: MeasureType; sets: GridSet[]; showRir?: boolean }) {
  const labels = setLabels(sets)
  return (
    <div className={styles.grid}>
      {sets.map((set, index) => (
        <SetCell key={index} label={labels[index]} measureType={measureType} set={set} rir={showRir ? set.effectiveRir : null} />
      ))}
    </div>
  )
}

/** 세트 한 칸. 종목의 측정 방식이 쓰지 않는 줄은 그리지 않는다 */
function SetCell({ label, measureType, set, rir }: { label: string; measureType: MeasureType; set: GridSet; rir?: number | null }) {
  // 어시스트는 보조 무게(−). 적지 않은 세트(다른 앱에서 가져온 횟수만)는 무게 줄이 없다
  const weighted =
    measureType === 'WEIGHT_REPS' ||
    measureType === 'WEIGHTED_BODYWEIGHT' ||
    (measureType === 'ASSISTED_BODYWEIGHT' && set.weightKg != null)
  return (
    <div className={`${styles.cell} ${set.isWarmup ? styles.warmup : ''} ${set.targetReps != null ? styles.fail : ''}`}>
      <span className={styles.label}>{label}</span>
      {weighted && (
        <span className={styles.value}>
          {measureType === 'WEIGHTED_BODYWEIGHT' ? '+' : measureType === 'ASSISTED_BODYWEIGHT' ? '−' : ''}
          {trimNumber(set.weightKg ?? 0)}
          <span className={styles.unit}>kg</span>
        </span>
      )}
      {measureType === 'TIME' ? (
        <span className={styles.value}>
          {set.durationSec ?? 0}
          <span className={styles.unit}>초</span>
        </span>
      ) : (
        <span className={`${styles.value} ${styles.count}`}>
          {set.reps ?? 0}
          {set.targetReps != null && <span className={styles.failOf}>/{set.targetReps}</span>}
          <span className={styles.unit}>회</span>
        </span>
      )}
      {isRir(rir) && <span className={`${styles.rir} ${set.targetReps != null ? styles.rirAuto : ''}`}>RIR {rirLabel(rir)}</span>}
    </div>
  )
}
