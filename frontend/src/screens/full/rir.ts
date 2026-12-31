import type { MeasureType } from '../../api/types'
import { GTG_ROUND } from './rounds.ts'

/**
 * RIR — 그 세트에서 몇 회 더 할 수 있었는지(결정 기록 D-44·D-45). 화면·API를 모르는 규칙만 둔다.
 *
 * <p>직접 적은 값(`manualRir`)과 세트에 적용되는 값은 다르다. 적용되는 값의 규칙은 서버(`Rir.effective`)와 같아야 한다 — 체크하기
 * 전의 줄은 서버가 아직 몰라 여기서 내고, 저장된 세트는 서버가 준 값과 견준다({@link readRir}).
 */
export const RIR_CHOICES = [0, 1, 2, 3, 4] as const

/** RIR을 정하는 데 쓰는 줄의 값 */
export interface RirRow {
  isWarmup: boolean
  /** 있으면 실패 세트 */
  targetReps: number | null
  /** 직접 적은 값. 실패·워밍업인 동안에는 적용되지 않고, 일반 세트로 돌아올 때를 위해 남아 있다 */
  manualRir: number | null
  /** 사용자가 실패로 표시해 0이 적용되는지. 이 화면이 생기기 전의 실패 세트와 가져온 실패 세트는 false다 */
  toFailure: boolean
}

/** RIR을 두는 카드인지. 횟수로 재는 종목만이고, 한계까지 하지 않는 GTG는 뺀다 */
export function acceptsRir({ measureType, round }: { measureType: MeasureType; round: number }): boolean {
  return measureType !== 'TIME' && round !== GTG_ROUND
}

/** 세트에 적용되는 RIR. 모르면 null이고, 0과 다르다 */
export function rirOf(card: { measureType: MeasureType; round: number }, row: RirRow): number | null {
  if (!acceptsRir(card) || row.isWarmup) return null
  if (row.targetReps != null) return row.toFailure ? 0 : null
  return row.manualRir
}

/** 직접 적을 수 있는 줄인지. 실패 세트는 고치지 못하고(예전 실패 세트는 모르는 채로 둔다) 워밍업에는 두지 않는다 */
export function canWriteRir(card: { measureType: MeasureType; round: number }, row: RirRow): boolean {
  return acceptsRir(card) && !row.isWarmup && row.targetReps == null
}

/** 실패로 표시해 0이 적용된 줄인지. 직접 적은 0과 가른다 */
export function isAutoZero(card: { measureType: MeasureType; round: number }, row: RirRow): boolean {
  return row.targetReps != null && rirOf(card, row) === 0
}

export function rirLabel(value: number): string {
  return value >= 4 ? '4+' : String(value)
}

/** 화면 읽기 프로그램이 읽는 뜻 */
export function rirSpoken(value: number): string {
  return value === 0 ? '더 못 함' : value >= 4 ? '4회 이상 더 가능' : `${value}회 더 가능`
}

/** 적을 수 있는 값인지. 4는 4회 이상이다 */
export function isRir(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 4
}

/** 저장하지 못했거나 저장됐는지 모르는 RIR. 화면의 `manualRir`은 서버가 확인해 준 값 그대로 두고, 적으려던 값을 따로 든다 */
export interface UnsavedRir {
  /** 적으려던 값. null이면 지우려던 것이다 */
  value: number | null
  /** 저장됐는지 확인하지 못했다. 아니면 저장되지 않은 것을 안다 */
  isUnknown: boolean
}

/** 줄에 적는 말. 저장된 값과 헷갈리지 않게 숫자만 적지 않는다 */
export function unsavedLabel({ value, isUnknown }: UnsavedRir, saved: number | null): string {
  const shown = value ?? saved
  const name = shown === null ? 'RIR' : `RIR ${rirLabel(shown)}`
  if (isUnknown) return `${name} 확인 안 됨`
  return value === null ? `${name} 못 지움` : `${name} 저장 안 됨`
}

/** 고르는 자리에 적는 말 */
export function unsavedMessage({ value, isUnknown }: UnsavedRir): string {
  if (value === null) return isUnknown ? 'RIR을 지웠는지 확인하지 못했어요' : 'RIR을 지우지 못했어요'
  return `RIR ${rirLabel(value)} · ${isUnknown ? '저장됐는지 확인하지 못했어요' : '저장하지 못했어요'}`
}

/**
 * 서버가 준 세트의 RIR.
 *
 * <ul>
 *   <li>{@code known} — 세 값이 다 있고 서로 맞는다.</li>
 *   <li>{@code absent} — 세 값이 모두 없다. RIR을 모르는 이전 서버다.</li>
 *   <li>{@code unreadable} — 일부만 없거나, 모양이 틀리거나, 서버가 적용한다는 값이 규칙과 다르다. 저장됐는지 알 수 없다.</li>
 * </ul>
 */
export type RirAnswer = { state: 'known'; manualRir: number | null; toFailure: boolean } | { state: 'absent' | 'unreadable' }

export function readRir(
  card: { measureType: MeasureType; round: number },
  set: { isWarmup: boolean; targetReps: number | null; manualRir?: unknown; toFailure?: unknown; effectiveRir?: unknown },
): RirAnswer {
  const { isWarmup, targetReps, manualRir, toFailure, effectiveRir } = set
  if (manualRir === undefined && toFailure === undefined && effectiveRir === undefined) return { state: 'absent' }
  if (!(manualRir === null || isRir(manualRir)) || typeof toFailure !== 'boolean') return { state: 'unreadable' }
  if (effectiveRir !== rirOf(card, { isWarmup, targetReps, manualRir, toFailure })) return { state: 'unreadable' }
  return { state: 'known', manualRir, toFailure }
}
