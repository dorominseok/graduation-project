import type { MeasureType } from '../../api/types'
import { koreaDay, serverToday } from '../../app/today.ts'
import { isInProgress, recentSets } from './bodyWeight.ts'
import type { DayRecord } from './bodyWeight.ts'
import { isRir } from './rir.ts'
import { GTG_ROUND } from './rounds.ts'
import { cardKey, DEFAULT_REST_SEC, MAX_ROUND } from './sessionPlan.ts'
import type { ExerciseCard, ParkedCard, SetRow } from './sessionPlan.ts'

/**
 * 기록 화면의 브라우저 임시 저장과, 어제 기록에 계획을 펼칠지 가르는 규칙(결정 기록 D-40).
 *
 * <p>얼마나 두는지와 언제 화면에 되살리는지는 따로다. 저장한 다음 날까지 두고, 되살리는 것은 지금 이어서 하는 운동일 때만이다.
 * 되살리지 않는 화면이 남아 있는 것을 덮으면 안 되므로, 계획을 펼친 화면과 한 것만 보는 지난 기록은 다른 자리에 남긴다.
 */

/** 임시 저장의 자리 — 계획을 펼친 화면({@code plan})이나 한 것만 보는 지난 기록({@code record}) */
export type DraftKind = 'plan' | 'record'

export interface Draft {
  /** 저장한 날(한국 날짜). 다음 날까지 둔다 */
  savedOn: string
  routineKey: string | null
  /** 카드 순서와 체크하지 않은 행. 저장된 행은 서버가 진실이라 넣지 않는다 */
  cards: ExerciseCard[]
  /** 루틴에서 빠져 화면에 없는 카드(결정 기록 D-42). 없으면 적지 않는다 */
  parked?: ParkedCard[]
  /**
   * 계획을 펼친 화면에서 체크되어 있던 세트의 번호와 저장된 시각(밀리초). D-40 전에 남긴 것과 지난 기록에는 없다. 시각까지 적는 것은
   * 지난 기록에서 체크를 풀었다 다시 하면 번호는 그대로고 시각만 지금이 되기 때문이다
   */
  checked?: Record<string, number>
}

export interface DraftSlot {
  userId: number
  performedOn: string
  kind: DraftKind
  /** 카드를 만든 루틴의 모양. 다음에 열 때 종목마다 바뀌었는지 본다 */
  routineKey: string | null
}

const DRAFT_PREFIX = 'session-draft'
const DAY_MS = 24 * 60 * 60 * 1000
const DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i
const MEASURE_TYPES: MeasureType[] = [
  'WEIGHT_REPS',
  'BODYWEIGHT_REPS',
  'WEIGHTED_BODYWEIGHT',
  'ASSISTED_BODYWEIGHT',
  'TIME',
]

function draftKey(userId: number, performedOn: string, kind: DraftKind): string {
  return `${DRAFT_PREFIX}:${userId}:${performedOn}${kind === 'record' ? ':record' : ''}`
}

/** 읽다가 버린 것. 하나라도 있으면 원본을 덮지 않는다 */
interface Losses {
  /** 칸이나 줄, 카드 */
  any: boolean
  /** 카드째로 */
  card: boolean
}

/** 칸 하나. 없으면 그 칸이 생기기 전에 남긴 것이라 {@code empty}고, 있는데 모양이 다르면 깨진 것이다 */
function fieldOf<T>(value: unknown, isValid: (value: unknown) => boolean, empty: T, losses: Losses): T {
  if (value === undefined) return empty
  if (isValid(value)) return value as T
  losses.any = true
  return empty
}

const isNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
const isNumberOrNull = (value: unknown) => value === null || isNumber(value)
const isTextOrNull = (value: unknown) => value === null || typeof value === 'string'
const isFlag = (value: unknown) => typeof value === 'boolean'
const isRirOrNull = (value: unknown) => value === null || isRir(value)
const isObject = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value)
const isRound = (value: unknown) => Number.isInteger(value) && Number(value) >= GTG_ROUND && Number(value) <= MAX_ROUND

/** 저장된 세트가 아니라 체크 전의 행이라 {@code savedId}는 늘 비운다. 나중에 생긴 칸은 예전 것에 없다 */
function readRow(raw: unknown, losses: Losses): SetRow | null {
  if (!isObject(raw)) {
    losses.any = true
    return null
  }
  const row = raw as Partial<SetRow>
  const hasId = typeof row.clientSetId === 'string' && UUID.test(row.clientSetId)
  if (!hasId) losses.any = true
  return {
    clientSetId: hasId ? row.clientSetId! : crypto.randomUUID(),
    weightKg: fieldOf(row.weightKg, isNumberOrNull, null, losses),
    reps: fieldOf(row.reps, isNumberOrNull, null, losses),
    durationSec: fieldOf(row.durationSec, isNumberOrNull, null, losses),
    isWarmup: fieldOf(row.isWarmup, isFlag, false, losses),
    targetReps: fieldOf(row.targetReps, isNumberOrNull, null, losses),
    restSec: fieldOf(row.restSec, isNumber, DEFAULT_REST_SEC, losses),
    savedId: null,
    recordedAt: null,
    wasSaved: fieldOf(row.wasSaved, isFlag, false, losses),
    // 이 칸이 생기기 전에 남긴 줄은 직접 적은 것인지 알 수 없다. 지우지 않는 쪽으로 본다
    edited: fieldOf(row.edited, isFlag, true, losses),
    bodyWeightKg: fieldOf(row.bodyWeightKg, isNumberOrNull, null, losses),
    // 틀린 값을 비슷한 숫자로 바꾸거나, 깨진 표시로 RIR 0을 적용하지 않는다
    manualRir: fieldOf(row.manualRir, isRirOrNull, null, losses),
    toFailure: fieldOf(row.toFailure, isFlag, false, losses),
  }
}

/** 회차(D-22) 전에 남긴 카드에는 회차가 없다 — 1회차다. 있는데 틀렸으면 어느 회차인지 모르므로 짐작하지 않고 카드째 버린다 */
function readCard(raw: unknown, losses: Losses): ExerciseCard | null {
  const card = raw as Partial<ExerciseCard> | null
  if (
    !Number.isInteger(card?.exerciseId) ||
    typeof card?.name !== 'string' ||
    !Array.isArray(card.rows) ||
    !MEASURE_TYPES.includes(card.measureType as MeasureType) ||
    !(card.round === undefined || isRound(card.round))
  ) {
    losses.any = losses.card = true
    return null
  }
  return {
    exerciseId: card.exerciseId!,
    round: card.round ?? 1,
    name: card.name,
    measureType: card.measureType!,
    routineTarget: fieldOf(card.routineTarget, isTextOrNull, null, losses),
    rows: card.rows.map((row) => readRow(row, losses)).filter((row) => row !== null),
  }
}

/** 같은 카드가 둘이면 하나로 모은다 */
function readCards(raw: unknown[], losses: Losses): ExerciseCard[] {
  const cards = new Map<string, ExerciseCard>()
  for (const card of raw.map((it) => readCard(it, losses))) {
    if (card === null) continue
    const same = cards.get(cardKey(card))
    if (same) same.rows.push(...card.rows)
    else cards.set(cardKey(card), card)
  }
  return [...cards.values()]
}

/** 빠질 때의 세트 수가 없으면 0 — 돌아올 때 지금 계획까지 채운다 */
function readParked(raw: unknown, losses: Losses): ParkedCard[] {
  return fieldOf<unknown[]>(raw, Array.isArray, [], losses).flatMap((it) =>
    readCards([it], losses).map((card) => ({ ...card, planned: fieldOf((it as Partial<ParkedCard>).planned, isNumber, 0, losses) })),
  )
}

/** 읽은 임시 저장 */
interface DraftRead {
  draft: Draft | null
  /** 못 읽은 것이 있다. 사용자가 손대기 전에는 덮지 않는다 */
  damaged: boolean
  /** 카드째 못 읽은 것이 있다. 여기 없는 루틴 종목이 뺀 것인지 깨진 것인지 알 수 없다 */
  cardLost: boolean
}

const NOTHING: DraftRead = { draft: null, damaged: false, cardLost: false }
const UNREADABLE: DraftRead = { draft: null, damaged: true, cardLost: true }

function parseDraft(raw: string | null): DraftRead {
  if (raw === null) return NOTHING
  try {
    const stored = JSON.parse(raw) as Partial<Draft> | null
    if (!Array.isArray(stored?.cards)) return UNREADABLE
    const losses: Losses = { any: false, card: false }
    const cards = readCards(stored.cards, losses)
    // 화면에 없던 카드라, 깨졌어도 화면의 루틴 종목이 없어진 것은 아니다
    const parkedLosses: Losses = { any: false, card: false }
    const parked = readParked(stored.parked, parkedLosses)
    const checked = fieldOf<Draft['checked']>(stored.checked, isObject, undefined, losses)
    const draft: Draft = {
      savedOn: fieldOf(stored.savedOn, (value) => typeof value === 'string' && DATE.test(value), '', losses),
      routineKey: fieldOf(stored.routineKey, isTextOrNull, null, losses),
      cards,
      ...(parked.length > 0 ? { parked } : {}),
      ...(checked ? { checked } : {}),
    }
    return { draft, damaged: losses.any || parkedLosses.any, cardLost: losses.card }
  } catch {
    return UNREADABLE
  }
}

/** 저장한 다음 날까지 둔다. 저장한 날을 읽을 수 없으면 기록의 날짜로 본다 */
function isExpired(key: string, savedOn: string | undefined): boolean {
  return (savedOn || (key.split(':')[2] ?? '')) < koreaDay(Date.now() - DAY_MS)
}

/** 한 자리를 읽는다. 지난 것은 지우기 전이라도 없는 것이다 — 지우는 것은 다음에 저장할 때라, 그 사이에 저장한 적이 있는지로 갈리면 안 된다 */
function readSlot(key: string): DraftRead {
  const read = parseDraft(localStorage.getItem(key))
  return read.draft && isExpired(key, read.draft.savedOn) ? NOTHING : read
}

/** 그날 임시 저장. 되살릴지는 부르는 쪽이 정한다({@link planSourceOf}). 지난 것은 돌려주지 않는다 */
export function readDraft(userId: number, performedOn: string, kind: DraftKind): DraftRead {
  try {
    const own = readSlot(draftKey(userId, performedOn, kind))
    if (kind === 'plan' || own.draft !== null || own.damaged) return own
    // D-40 전에는 지난 기록도 계획과 같은 자리에 남겼다. 그날이 아닌 날 저장했으면 지난 기록의 것이다
    const old = readSlot(draftKey(userId, performedOn, 'plan'))
    return old.draft && old.draft.checked === undefined && old.draft.savedOn !== performedOn
      ? { ...old, draft: { ...old.draft, routineKey: null } }
      : own
  } catch {
    return UNREADABLE
  }
}

function dropExpired() {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i)
    if (key?.startsWith(`${DRAFT_PREFIX}:`) && isExpired(key, parseDraft(localStorage.getItem(key)).draft?.savedOn)) {
      localStorage.removeItem(key)
    }
  }
}

function checkedTimes(cards: ExerciseCard[]): Record<string, number> {
  const saved = cards.flatMap((card) => card.rows).filter((row) => row.savedId !== null && row.recordedAt !== null)
  return Object.fromEntries(saved.map((row) => [row.clientSetId, Date.parse(row.recordedAt!)]))
}

/**
 * 체크하지 않은 행을 남긴다. 오래된 것은 이참에 지운다.
 *
 * @param parked 루틴에서 빠져 화면에 없는 카드
 * @return 저장하지 못했으면 false. 전에 남긴 것은 그대로 있다
 */
export function saveDraft(
  { userId, performedOn, kind, routineKey }: DraftSlot,
  cards: ExerciseCard[],
  parked: ParkedCard[] = [],
): boolean {
  const draft: Draft = {
    savedOn: serverToday(),
    routineKey,
    cards: cards.map((card) => ({ ...card, rows: card.rows.filter((row) => row.savedId === null) })),
    ...(parked.length > 0 ? { parked } : {}),
    ...(kind === 'plan' ? { checked: checkedTimes(cards) } : {}),
  }
  try {
    dropExpired()
    localStorage.setItem(draftKey(userId, performedOn, kind), JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

/**
 * 무엇으로 계획을 펼칠지. {@code routine}은 서버의 루틴과 여기 남은 것, {@code draft}는 여기 남은 것만, null은 한 것만 보인다.
 *
 * <p>오늘 기록이거나 자정을 넘겨 이어서 하는 운동({@link isInProgress})이면 펼친다. 첫 세트를 자정 뒤에 했거나 켜 둔 화면에서
 * 오래 쉬고 이어 했으면 세트가 어제에 닿지 않는데, 이 브라우저에서 계획을 펼쳐 둔 화면의 줄로 저장한 세트가 30분 안 간격으로 이어지면
 * 그것도 이어서 하는 운동이다. 지난 기록을 열어 빠뜨린 세트를 적거나 체크를 풀었다 다시 한 것은 그 화면에서 저장한 세트가 아니라서
 * 걸리지 않는다. 임시 저장을 언제 했는지는 보지 않는다 — 화면을 열기만 해도 바뀐다.
 *
 * <p>계획을 펼치는 규칙일 뿐이다. 체중을 채우거나 프로필에 남기는 것은 {@link isInProgress}만 본다(D-33).
 */
export function planSourceOf(session: DayRecord, draft: Draft | null, now: Date): 'routine' | 'draft' | null {
  // 서버는 앞날 기록을 만들지 않는다. 기기보다 뒷날이면 기기 시계가 늦은 것이다
  if (session.performedOn >= koreaDay(now.getTime())) return 'routine'
  const recent = recentSets(session, now)
  if (!isInProgress(session, now)) {
    const checked = draft?.checked
    if (session.performedOn !== koreaDay(now.getTime() - DAY_MS) || !checked) return null
    // 저장 응답을 못 받고 나갔으면 그 줄은 체크하지 않은 채로 남아 있다
    const waiting = new Set(draft.cards.flatMap((card) => card.rows.map((row) => row.clientSetId)))
    if (!recent.some((set) => checked[set.clientSetId] === set.time || waiting.has(set.clientSetId))) return null
  }
  // GTG는 틈틈이 하는 세트라 루틴을 하고 있다는 뜻이 아니다
  return recent.some((set) => set.round !== GTG_ROUND) ? 'routine' : 'draft'
}
