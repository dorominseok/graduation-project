import { unreadableAnswer } from '../../api/errors.ts'
import type { CreateSetRequest, MeasureType, UpdateSetRequest } from '../../api/types'
import { acceptsRir, readRir } from './rir.ts'
import type { RirAnswer, UnsavedRir } from './rir.ts'
import type { SetRow } from './sessionPlan.ts'

/**
 * 세트를 저장하고 고치는 요청의 본문과, 그 답을 읽는 규칙(결정 기록 D-33·D-45). 화면을 모르는 순수 함수만 둔다.
 *
 * <p>화면은 답을 기다리지 않고 먼저 바뀐다. 그래서 200이 왔다는 것만으로는 화면과 서버가 같다고 볼 수 없다 — 답이 그 세트의 것인지,
 * 보낸 대로 들어갔는지를 답의 값으로 확인한다.
 */

/** 세트에서 숫자로 입력하는 값 */
export type Field = 'weightKg' | 'reps' | 'durationSec'

/** 측정 유형이 실제로 쓰는 입력 칸만 고른다. */
export function fieldsOf(measureType: MeasureType): Field[] {
  if (measureType === 'TIME') return ['durationSec']
  if (measureType === 'BODYWEIGHT_REPS') return ['reps']
  return ['weightKg', 'reps']
}

type RirValues = Pick<SetRow, 'manualRir' | 'toFailure'>

/** 서버에 저장되는 세트의 값. RIR 두 칸은 서버가 알려 주지 않으면 없다 — 모르는 것과 적지 않은 것(null)은 다르다 */
export type SetValues = Pick<SetRow, 'weightKg' | 'reps' | 'durationSec' | 'isWarmup' | 'targetReps' | 'bodyWeightKg'> & Partial<RirValues>

/** 세트가 있는 카드 — 종목, 회차, 기록 방식 */
export interface SetCard {
  exerciseId: number
  round: number
  measureType: MeasureType
}

export function valuesOf(row: SetRow): SetValues & RirValues {
  const { weightKg, reps, durationSec, isWarmup, targetReps, bodyWeightKg, manualRir, toFailure } = row
  return { weightKg, reps, durationSec, isWarmup, targetReps, bodyWeightKg, manualRir, toFailure }
}

/** 완료 체크의 본문. RIR을 두지 않는 카드(시간 종목·GTG)에는 RIR을 보내지 않는다. 워밍업은 담아 둔 값을 보낸다 */
export function createBody(card: SetCard, row: SetRow, bodyWeightKg: number | null): CreateSetRequest {
  const targetReps = row.isWarmup ? null : row.targetReps
  return {
    clientSetId: row.clientSetId,
    exerciseId: card.exerciseId,
    weightKg: row.weightKg,
    reps: row.reps,
    durationSec: row.durationSec,
    isWarmup: row.isWarmup,
    targetReps,
    round: card.round,
    // 맨몸·어시스트 종목은 그때 몸무게를 함께(결정 기록 D-26). 모르면 비운다
    bodyWeightKg,
    ...(acceptsRir(card) && row.manualRir !== null ? { manualRir: row.manualRir } : {}),
    ...(acceptsRir(card) && targetReps !== null && row.toFailure ? { toFailure: true as const } : {}),
  }
}

/** RIR을 두지 않는 카드면 RIR 칸을 뺀다. 보내도 서버가 버려서, 답과 견주면 거절당한 것처럼 보인다 */
export function changeFor(card: SetCard, change: Partial<SetValues>): Partial<SetValues> {
  if (acceptsRir(card)) return change
  return Object.fromEntries(Object.entries(change).filter(([key]) => key !== 'manualRir' && key !== 'toFailure'))
}

/**
 * 고치는 요청의 본문. 비우는 신호가 있는 것은 목표 횟수(0)와 RIR(null)뿐이고, 다른 칸의 null은 보내지 않는다. 실패 표시는 켤 때만
 * 보낸다 — 푸는 것은 종류를 바꿀 때 서버가 한다
 */
export function patchBody(change: Partial<SetValues>): UpdateSetRequest {
  const { manualRir, toFailure, targetReps, ...rest } = change
  return {
    ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== null)),
    ...(targetReps !== undefined ? { targetReps: targetReps ?? 0 } : {}),
    ...(manualRir !== undefined ? { manualRir } : {}),
    ...(toFailure === true ? { toFailure } : {}),
  }
}

/** 읽은 답 */
export interface SetAnswer {
  id: number
  recordedAt: string
  values: SetValues
  rir: RirAnswer['state']
}

const isId = (value: unknown) => Number.isInteger(value) && Number(value) > 0
const isNumberOrNull = (value: unknown) => value === null || (typeof value === 'number' && Number.isFinite(value))

/**
 * 서버가 준 세트를 읽는다. 빈 답·모양이 틀린 답·다른 세트의 답이면 저장됐는지 알 수 없는 실패({@link unreadableAnswer})로 던진다. 부르는
 * 쪽은 응답을 잃었을 때와 같이 다시 읽어 확인한다 — 다시 보내지 않는다.
 *
 * <p>RIR만 이상하면 던지지 않는다. 무게·횟수까지 저장되지 않은 것처럼 되돌리지 않게, 어떤 상태인지만 알린다.
 *
 * @param savedId 고치는 요청이면 그 세트의 서버 번호
 */
export function readAnswer(raw: unknown, card: SetCard, sessionId: number, clientSetId: string, savedId?: number): SetAnswer {
  const set = (raw ?? {}) as Record<string, unknown>
  const isThisSet =
    isId(set.id) &&
    (savedId === undefined || set.id === savedId) &&
    set.clientSetId === clientSetId &&
    set.sessionId === sessionId &&
    set.exerciseId === card.exerciseId &&
    set.round === card.round
  const isReadable =
    typeof set.recordedAt === 'string' &&
    !Number.isNaN(Date.parse(set.recordedAt)) &&
    typeof set.isWarmup === 'boolean' &&
    [set.weightKg, set.reps, set.durationSec, set.targetReps, set.bodyWeightKg].every(isNumberOrNull)
  if (!isThisSet || !isReadable) throw unreadableAnswer()
  const { id, recordedAt, weightKg, reps, durationSec, isWarmup, targetReps, bodyWeightKg } = set as unknown as SetValues & {
    id: number
    recordedAt: string
  }
  const rir = readRir(card, set as unknown as SetValues)
  return {
    id,
    recordedAt,
    values: {
      weightKg,
      reps,
      durationSec,
      isWarmup,
      targetReps,
      bodyWeightKg,
      ...(rir.state === 'known' ? { manualRir: rir.manualRir, toFailure: rir.toFailure } : {}),
    },
    rir: rir.state,
  }
}

/**
 * 고친 RIR이 보낸 대로 들어가지 않았는지. 이전 서버라 답에 없거나, 그 사이 다른 기기에서 종류가 바뀌어 서버가 적용하지 않은 것이다.
 * 200이 와도 저장된 것이 아니다
 */
export function isRirMissed(change: Partial<SetValues>, saved: Partial<SetValues>): boolean {
  const isLost = change.manualRir !== undefined && saved.manualRir !== change.manualRir
  // 이전 서버에는 풀 실패 표시도 없다
  return isLost || (change.toFailure !== undefined && (saved.toFailure ?? false) !== change.toFailure)
}

/** 체크를 푼 줄. 값은 그대로 남아 다시 체크하면 같은 세트가 된다 — 적어 둔 RIR과 실패 표시, 실패·워밍업이라 숨은 RIR도 그렇다 */
export function uncheckedRow({ manualRir, unsavedRir }: SetRow): Partial<SetRow> {
  return {
    savedId: null,
    recordedAt: null,
    wasSaved: true,
    // 저장하지 못한 RIR이 있으면 그것이 마지막으로 적은 값이다. 다시 체크할 때 세트와 함께 저장된다
    manualRir: unsavedRir?.value !== undefined ? unsavedRir.value : manualRir,
    unsavedRir: undefined,
  }
}

/** 완료 체크의 답을 화면에 옮기는 데 필요한 것 */
interface Created {
  /** 처음 보낸 값. 전에 보냈는데 저장됐는지 모르는 세트면 그때의 값이다 */
  first: SetValues
  /** 이번에 보낸 값 */
  sent: SetValues
  /** 답이 온 지금 화면의 값 */
  now: SetValues & RirValues
  answer: SetAnswer
  /** 완료 체크를 보낸 뒤 RIR을 지운 것이 따로 남아 있다. 지운 줄은 적은 적 없는 줄과 같아 보인다 */
  isCleared?: boolean
}

/** 완료 체크 뒤의 줄 */
export interface AfterCreate {
  /** 줄에 넣을 값 */
  values: SetValues & RirValues
  /** 이어서 보낼 값. 없으면 비었다 */
  change: Partial<SetValues>
  unsavedRir?: UnsavedRir
  /** 알릴 것 — RIR을 모르는 서버다 · 이미 다른 값으로 저장돼 있던 세트다 · RIR이 저장됐는지 모른다 */
  notice: 'unsupported' | 'replaced' | 'unknown' | null
}

/**
 * 완료 체크의 답이 온 뒤 줄의 값과 이어서 보낼 값.
 *
 * <p>답이 화면과 다르다는 것만으로는 보내지 않는다. 같은 세트가 이미 있으면 서버는 저장된 값을 그대로 돌려주는데, 그것이 다른 기기의
 * 새 값일 수 있다. 사용자가 고친 것이 확실한 칸만 보낸다.
 *
 * <ul>
 *   <li>이번 요청을 보낸 뒤에 고쳤다.</li>
 *   <li>전에 보내고 답을 잃은 뒤에 고쳤고, 서버에는 그때 보낸 값이 그대로 있다.</li>
 * </ul>
 *
 * RIR은 거기에 더해 서버에 있는 것이 내가 보낸 값일 때만 보낸다. 나머지는 서버 값으로 맞춘다. 적거나 지운 RIR이 그렇게 밀려나면 버리지
 * 않고 저장하지 못한 것으로 남긴다 — 서버의 RIR을 읽을 수 없을 때도 그렇다. 지운 것(null)과 모르는 것은 다르다.
 */
export function afterCreate(card: SetCard, { first, sent, now, answer, isCleared = false }: Created): AfterCreate {
  const saved = answer.values
  const hasRir = acceptsRir(card)
  const isRirKnown = hasRir && answer.rir === 'known'
  const baseKeys = [...fieldsOf(card.measureType), 'isWarmup', 'targetReps', 'bodyWeightKg'] as const
  const keys: (keyof SetValues)[] = [...baseKeys, ...(isRirKnown ? (['manualRir', 'toFailure'] as const) : [])]
  const differs = keys.filter((key) => now[key] !== saved[key])
  const canClear = (key: keyof SetValues) => key === 'targetReps' || key === 'manualRir'
  const isEdited = (key: keyof SetValues) => now[key] !== sent[key] || (sent[key] !== first[key] && saved[key] === first[key])
  const isMine = (key: keyof SetValues) => key !== 'manualRir' || saved[key] === sent[key] || saved[key] === first[key]
  const change = Object.fromEntries(
    differs
      .filter((key) => isEdited(key) && isMine(key))
      .filter((key) => now[key] !== null || canClear(key))
      .map((key) => [key, now[key]]),
  ) as Partial<SetValues>
  // 실패로 표시한 것은 목표와 한 번에 고친 것이다. 서버의 RIR을 몰라도 떼어 놓지 않는다
  if (hasRir && !isRirKnown && change.targetReps != null && now.toFailure) change.toFailure = true

  const isTyped = hasRir && (isCleared || [now, sent, first].some((it) => (it.manualRir ?? null) !== null))
  const isSame = answer.rir !== 'unreadable' && now.manualRir === (saved.manualRir ?? null)
  const isRirLost = isTyped && change.manualRir === undefined && !isSame
  const isMarkLost = hasRir && now.toFailure && now.targetReps !== null && !now.isWarmup && saved.toFailure !== true && change.toFailure === undefined
  const isReplaced = differs.some((key) => change[key] === undefined)
  return {
    values: {
      ...now,
      ...Object.fromEntries(baseKeys.map((key) => [key, saved[key]])),
      manualRir: saved.manualRir ?? null,
      toFailure: saved.toFailure ?? false,
      ...change,
    },
    change,
    ...(isRirLost ? { unsavedRir: { value: now.manualRir, isUnknown: answer.rir === 'unreadable' } } : {}),
    notice:
      answer.rir !== 'known' && (isRirLost || isMarkLost)
        ? answer.rir === 'absent'
          ? 'unsupported'
          : 'unknown'
        : isReplaced
          ? 'replaced'
          : null,
  }
}
