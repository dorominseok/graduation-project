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

/** 직전 운동에 적은 값. 이번 값과 헷갈리지 않게 숫자만 적지 않는다 */
export function previousLabel(value: number): string {
  return `지난번 ${rirLabel(value)}`
}

/** 화면 읽기 프로그램이 읽는 뜻 */
export function rirSpoken(value: number): string {
  return value === 0 ? '더 못 함' : value >= 4 ? '4회 이상 더 가능' : `${value}회 더 가능`
}

/** 적을 수 있는 값인지. 4는 4회 이상이다 */
export function isRir(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 4
}

/**
 * 저장된 세트의 RIR이 화면과 서버에서 같다고 할 수 없는 까닭. 줄의 `manualRir`은 서버가 마지막으로 확인해 준 값 그대로 두고 여기에
 * 따로 든다.
 */
export interface UnsavedRir {
  /** 적으려던 값. null이면 지우려던 것이다. 그만뒀으면 없다 */
  value?: number | null
  /** 지금 서버에 무엇이 있는지 모른다. 그때 `manualRir`은 전에 확인한 값일 뿐이라 저장된 값으로 보이지 않는다 */
  isUnknown: boolean
  /** 그만두고 서버의 값을 읽는 중이다 */
  isReading?: boolean
}

/**
 * 서버의 RIR을 알게 된 뒤에도 남는 것. 적으려던 값이 저장돼 있거나 그만둔 것이면 남지 않는다.
 *
 * @param saved 서버에 있는 값
 */
export function leftUnsaved({ value }: UnsavedRir, saved: number | null): UnsavedRir | undefined {
  return value === undefined || value === saved ? undefined : { value, isUnknown: false }
}

/** 지울 것이 있는지. 저장됐는지 모르면 서버에 있을 수 있어 지우기를 남긴다 */
export function canClearRir(saved: number | null, unsaved: UnsavedRir | undefined): boolean {
  return saved !== null || unsaved?.isUnknown === true
}

/** 줄에 적는 말. 저장된 값과 헷갈리지 않게 숫자만 적지 않는다 */
export function unsavedLabel({ value, isUnknown, isReading }: UnsavedRir, saved: number | null): string {
  if (isReading) return 'RIR 확인 중'
  if (isUnknown) return value == null ? 'RIR 확인 안 됨' : `RIR ${rirLabel(value)} 확인 안 됨`
  return value == null ? `RIR ${saved === null ? '' : `${rirLabel(saved)} `}못 지움` : `RIR ${rirLabel(value)} 저장 안 됨`
}

/** 숫자를 소리 내어 읽으면 받침으로 끝나는지 — 영 · 일 · 삼. "4+"는 "사 플러스"다 */
const endsInFinal = (value: number) => value === 0 || value === 1 || value === 3

/**
 * 고르는 자리에 적는 말. 저장하지 못한 것이 확실할 때만 지금 저장된 값을 함께 적는다({@code detail}) — 저장됐는지 모르면 그 값도
 * 모른다.
 */
export function unsavedMessage({ value, isUnknown, isReading }: UnsavedRir, saved: number | null): { text: string; detail?: string } {
  if (value === undefined) return { text: isReading ? '저장된 RIR을 확인하고 있어요' : '저장된 RIR을 확인하지 못했어요' }
  if (isUnknown) return { text: rirFailure('unknown', value) }
  return {
    text: rirFailure('failed', value),
    detail: saved === null ? '현재 저장된 RIR은 없어요' : `현재 저장된 값은 RIR ${rirLabel(saved)}${endsInFinal(saved) ? '이에요' : '예요'}`,
  }
}

/** 그만두는 버튼에 적는 말. 저장된 값을 알면 누른 뒤 무엇이 남는지 적는다 */
export function giveUpLabel({ isUnknown }: UnsavedRir, saved: number | null): string {
  if (isUnknown) return '그만두기'
  return saved === null ? '입력 취소' : '저장된 값 유지'
}

/** 저장하지 못했거나 저장됐는지 모를 때의 말. 알림과 고르는 자리가 같은 말을 쓴다. null이면 지우려던 것이다 */
export function rirFailure(result: 'failed' | 'unknown', value: number | null): string {
  if (value === null) return result === 'failed' ? 'RIR을 지우지 못했어요' : 'RIR이 지워졌는지 확인하지 못했어요'
  const name = `RIR ${rirLabel(value)}`
  if (result === 'failed') return `${name}${endsInFinal(value) ? '을' : '를'} 저장하지 못했어요`
  return `${name}${endsInFinal(value) ? '이' : '가'} 저장됐는지 확인하지 못했어요`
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
