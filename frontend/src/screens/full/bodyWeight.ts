import type { MeasureType } from '../../api/types'

/**
 * 몸무게가 들어가는 종목의 계산(결정 기록 D-26·D-33). 화면·API를 모르는 순수 함수만 둔다 — `npm test`가 Node로 바로 읽는다
 * (그래서 다른 파일은 타입만 가져온다).
 *
 * <p>규칙 하나: 저장된 세트의 부하는 그 세트에 적힌 체중으로만 낸다. 다른 세트나 지금 체중으로 메우면 체중이 바뀔 때마다
 * 지난 기록이 바뀐다. 모르면 모른다고 한다.
 */

/** 계산에 쓰는 줄의 값. 화면의 {@code SetRow}가 그대로 맞는다 */
export interface WeightRow {
  /** null이면 아직 서버에 없는 줄 */
  savedId: number | null
  weightKg: number | null
  reps: number | null
  isWarmup: boolean
  bodyWeightKg: number | null
}

export interface WeightCard<Row extends WeightRow = WeightRow> {
  measureType: MeasureType
  rows: Row[]
}

/** 몸무게가 무게에 들어가는 종목 — 맨몸, 중량 맨몸(몸무게 + 추가), 어시스트(몸무게 − 보조). 카드에 체중 칸이 있다 */
export function usesBodyWeight(measureType: MeasureType): boolean {
  return measureType === 'BODYWEIGHT_REPS' || measureType === 'WEIGHTED_BODYWEIGHT' || measureType === 'ASSISTED_BODYWEIGHT'
}

/**
 * 세트 하나가 받은 부하. 하나라도 모르면 null — 보조 무게를 적지 않은 어시스트는 체중 전체를 든 것이 아니다. 0kg이라고 적은
 * 것은 아는 값이다.
 */
export function loadOf(measureType: MeasureType, weightKg: number | null, bodyWeightKg: number | null): number | null {
  switch (measureType) {
    case 'WEIGHT_REPS':
      return weightKg
    case 'BODYWEIGHT_REPS':
      return bodyWeightKg
    case 'WEIGHTED_BODYWEIGHT':
      return bodyWeightKg == null || weightKg == null ? null : bodyWeightKg + weightKg
    case 'ASSISTED_BODYWEIGHT':
      return bodyWeightKg == null || weightKg == null ? null : Math.max(0, bodyWeightKg - weightKg)
    default:
      return null
  }
}

/** 지표 하나. value가 null인데 missing이 있으면 그것을 몰라서 못 낸 것이다 */
export interface Total {
  value: number | null
  missing: 'bodyWeight' | 'assist' | null
}

export interface CardStats {
  /** 최대 무게 — 저장된 세트 모두(워밍업 포함)에서 */
  max: Total
  /** 볼륨 — 저장된 본세트의 무게 × 횟수 합 */
  volume: Total
  /** 중량 맨몸을 추가 중량만으로 센 것인지. 체중 포함과 섞어 더하지 않는다 */
  addedOnly: boolean
}

/**
 * 카드 위 최대 무게·볼륨. 지표마다 그 지표가 세는 세트를 모두 알 때만 낸다 — 아는 것만 더하면 전체처럼 보인다.
 *
 * <p>중량 맨몸은 체중을 모르는 본세트가 하나라도 있으면 둘 다 추가 중량으로 센다. 기준은 본세트로 정한다 — 워밍업의 체중이
 * 빠졌다고 본세트 볼륨의 기준이 바뀌지 않게(D-33). 본세트가 없으면 저장된 세트로 정한다.
 */
export function cardStats(card: WeightCard): CardStats {
  const { measureType } = card
  const saved = card.rows.filter((row) => row.savedId !== null)
  const working = saved.filter((row) => !row.isWarmup)
  const basis = working.length > 0 ? working : saved
  const addedOnly = measureType === 'WEIGHTED_BODYWEIGHT' && basis.some((row) => row.bodyWeightKg == null)

  const load = (row: WeightRow) => (addedOnly ? row.weightKg : loadOf(measureType, row.weightKg, row.bodyWeightKg))
  const total = (rows: WeightRow[], sum: (loads: number[]) => number): Total => {
    if (rows.length === 0) return { value: null, missing: null }
    const loads = rows.map(load)
    if (loads.every((value) => value != null)) return { value: sum(loads), missing: null }
    if (usesBodyWeight(measureType) && !addedOnly && rows.some((row) => row.bodyWeightKg == null)) {
      return { value: null, missing: 'bodyWeight' }
    }
    return { value: null, missing: measureType === 'ASSISTED_BODYWEIGHT' ? 'assist' : null }
  }

  return {
    max: total(saved, (loads) => Math.max(...loads)),
    volume: total(working, (loads) => loads.reduce((sum, value, index) => sum + value * (working[index].reps ?? 0), 0)),
    addedOnly,
  }
}
