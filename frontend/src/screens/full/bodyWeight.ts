import type { MeasureType } from '../../api/types'
import { koreaDay } from '../../app/today.ts'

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
  /** 체크를 푼 세트. 서버에서는 지웠지만 다시 체크하면 같은 세트다 */
  wasSaved: boolean
  weightKg: number | null
  reps: number | null
  isWarmup: boolean
  bodyWeightKg: number | null
}

export interface WeightCard<Row extends WeightRow = WeightRow> {
  measureType: MeasureType
  round: number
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

/** 값이 정해진 세트 — 저장된 세트와 체크를 푼 세트. 체중이 없으면 "없음"이 그 세트의 값이라 다시 체크해도 메우지 않는다 */
export function isRecorded(row: WeightRow): boolean {
  return row.savedId !== null || row.wasSaved
}

/** 그 줄들에 적힌 체중. 같은 값은 한 번만 */
function writtenWeights(rows: WeightRow[]): number[] {
  return [...new Set(rows.filter(isRecorded).map((row) => row.bodyWeightKg).filter((value) => value != null))]
}

/** 카드의 체중 칸 */
export interface BodyWeightField {
  /** 칸에 보이는 값이자 새 세트에 저장될 값. 적힌 체중이 서로 다르면 어느 하나를 대표로 보이지 않고 비운다 */
  value: number | null
  /** 적힌 체중이 서로 다르다 */
  mixed: boolean
  /** 체중이 없는 세트 수 */
  missing: number
}

/** @param forNewSets 이 카드에 적힌 체중이 없을 때 새 세트에 채울 값({@link newSetBodyWeight}) */
export function bodyWeightField(card: WeightCard, forNewSets: number | null): BodyWeightField {
  const written = writtenWeights(card.rows)
  const typed = card.rows.find((row) => !isRecorded(row) && row.bodyWeightKg != null)?.bodyWeightKg
  return {
    value: written.length > 1 ? null : (written[0] ?? typed ?? forNewSets),
    mixed: written.length > 1,
    missing: card.rows.filter((row) => isRecorded(row) && row.bodyWeightKg == null).length,
  }
}

/**
 * 이 카드에 적힌 체중이 없을 때 새 세트에 채울 값. 지금 하는 운동이면 마지막으로 적은 체중이다. 지난 기록에는 지금 체중을 쓰지
 * 않고, 같은 회차에 적힌 체중 → 같은 날에 적힌 체중을 본다. 서로 다른 값이 있으면 고르지 않고 비운다(D-33).
 *
 * <p>새 세트의 기본값일 뿐이다. 체중 없이 저장된 세트를 이것으로 계산하거나 채우지 않는다.
 */
export function newSetBodyWeight(card: WeightCard, dayCards: WeightCard[], inProgress: boolean, latest: number | null): number | null {
  if (inProgress) return latest
  for (const cards of [dayCards.filter((other) => other.round === card.round), dayCards]) {
    const written = writtenWeights(cards.flatMap((other) => other.rows))
    if (written.length > 0) return written.length === 1 ? written[0] : null
  }
  return null
}

/** 그 줄에 저장될 체중. 새 세트는 칸에 보이는 값 — 칸이 비었으면(체중이 서로 다른 카드) 방금 적어 둔 값 */
export function bodyWeightOf(row: WeightRow, field: BodyWeightField): number | null {
  return isRecorded(row) ? row.bodyWeightKg : (field.value ?? row.bodyWeightKg)
}

/**
 * 체중 칸의 값(적거나 "채우기"로 넣는 값)이 그 줄에 들어가는지. 체중이 빠진 세트가 있으면 빠진 세트에만 들어간다 — 적혀 있던
 * 체중을 모르고 덮지 않게. 빠진 세트가 없으면 카드 전체를 고치는 것이다.
 */
export function takesTyped(row: WeightRow, field: BodyWeightField): boolean {
  return !(field.missing > 0 && isRecorded(row) && row.bodyWeightKg != null)
}

/** 이보다 오래 쉬면 이어서 하는 운동으로 보지 않는다. 서버의 구간 간격(app.analysis.bout-gap)과 같다 */
const CONTINUING_GAP_MS = 30 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** 가져온 세트의 고정 번호는 UUID v5다. 저장 시각이 지어낸 값이라 언제 했는지 말해 주지 않는다 */
function isImported(clientSetId: string): boolean {
  return clientSetId[14] === '5'
}

export interface DayRecord {
  performedOn: string
  exercises: { round?: number; sets: { clientSetId: string; recordedAt: string }[] }[]
}

/** 지금부터 거슬러 30분 안 간격으로 이어지는 세트. 늦게 저장한 것이 앞이다 */
export function recentSets(session: DayRecord, now: Date): { clientSetId: string; round: number; time: number }[] {
  const sets = session.exercises
    .flatMap(({ round = 1, sets }) => sets.map((set) => ({ ...set, round, time: Date.parse(set.recordedAt) })))
    .filter((set) => !isImported(set.clientSetId))
    .sort((a, b) => b.time - a.time)
  const end = sets.findIndex((set, i) => (i === 0 ? now.getTime() : sets[i - 1].time) - set.time > CONTINUING_GAP_MS)
  return end < 0 ? sets : sets.slice(0, end)
}

/** 지금 하고 있는 운동의 기록인지. 시간이 가면 답이 바뀐다 — 화면을 켜 둔 채 언제까지 맞는지는 {@link inProgressUntil} */
export function isInProgress(session: DayRecord, now: Date): boolean {
  return inProgressUntil(session, now) !== null
}

/**
 * 지금 하고 있는 운동이면 그 답이 맞는 마지막 시각, 아니면 null. 오늘 기록이거나, 자정을 넘겨 이어서 하는 어제 기록이다. 오늘
 * 기록은 자정에, 어제 기록은 마지막 세트에서 30분이 지나면 다시 봐야 한다. 날짜는 서버와 같은 한국 날짜다.
 *
 * <p>어제 기록은 지금부터 거슬러 30분 안 간격으로 이어지는 세트가 어제에 닿을 때만이다. 마지막 저장이 방금인 것만으로는
 * 모른다 — 어제 운동을 오늘 몰아 적어도 그렇다.
 */
export function inProgressUntil(session: DayRecord, now: Date): number | null {
  if (session.performedOn === koreaDay(now.getTime())) {
    return Date.parse(`${session.performedOn}T00:00:00+09:00`) + DAY_MS - 1
  }
  if (session.performedOn !== koreaDay(now.getTime() - DAY_MS)) return null
  const recent = recentSets(session, now)
  return recent.some((set) => koreaDay(set.time) === session.performedOn) ? recent[0].time + CONTINUING_GAP_MS : null
}
