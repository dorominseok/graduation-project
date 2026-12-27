import type { MeasureType } from '../../api/types'
import { koreaDay, serverToday } from '../../app/today.ts'
import { isInProgress, recentSets } from './bodyWeight.ts'
import type { DayRecord } from './bodyWeight.ts'
import { GTG_ROUND } from './rounds.ts'
import { cardKey, DEFAULT_REST_SEC, MAX_ROUND } from './sessionPlan.ts'
import type { ExerciseCard, SetRow } from './sessionPlan.ts'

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
  /** 카드를 만든 루틴의 모양. 다음에 열 때 루틴이 바뀌었는지 본다 */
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

function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 저장된 세트가 아니라 체크 전의 행이라 {@code savedId}는 늘 비운다. 나중에 생긴 칸은 예전 것에 없다 */
function readRow(raw: unknown): SetRow | null {
  if (typeof raw !== 'object' || raw === null) return null
  const row = raw as Partial<SetRow>
  return {
    clientSetId: typeof row.clientSetId === 'string' && UUID.test(row.clientSetId) ? row.clientSetId : crypto.randomUUID(),
    weightKg: numberOf(row.weightKg),
    reps: numberOf(row.reps),
    durationSec: numberOf(row.durationSec),
    isWarmup: row.isWarmup === true,
    targetReps: numberOf(row.targetReps),
    restSec: numberOf(row.restSec) ?? DEFAULT_REST_SEC,
    savedId: null,
    recordedAt: null,
    wasSaved: row.wasSaved === true,
    bodyWeightKg: numberOf(row.bodyWeightKg),
  }
}

function readCard(raw: unknown): ExerciseCard | null {
  const card = raw as Partial<ExerciseCard> | null
  if (!Number.isInteger(card?.exerciseId) || typeof card?.name !== 'string' || !Array.isArray(card.rows)) return null
  if (!MEASURE_TYPES.includes(card.measureType as MeasureType)) return null
  // 회차(D-22) 전에 남긴 것에는 회차가 없다
  const round = Number.isInteger(card.round) && card.round! >= GTG_ROUND && card.round! <= MAX_ROUND ? card.round! : 1
  return {
    exerciseId: card.exerciseId!,
    round,
    name: card.name,
    measureType: card.measureType!,
    routineTarget: typeof card.routineTarget === 'string' ? card.routineTarget : null,
    rows: card.rows.map(readRow).filter((row) => row !== null),
  }
}

/** 읽은 임시 저장. {@code damaged}면 못 읽은 것이 있다 — 사용자가 손대기 전에는 덮지 않는다 */
interface DraftRead {
  draft: Draft | null
  damaged: boolean
}

function parseDraft(raw: string | null): DraftRead {
  if (raw === null) return { draft: null, damaged: false }
  try {
    const stored = JSON.parse(raw) as Partial<Draft> | null
    if (!Array.isArray(stored?.cards)) return { draft: null, damaged: true }
    const cards = new Map<string, ExerciseCard>()
    let damaged = false
    for (const card of stored.cards.map(readCard)) {
      if (card === null) {
        damaged = true
        continue
      }
      const same = cards.get(cardKey(card))
      if (same) same.rows.push(...card.rows)
      else cards.set(cardKey(card), card)
    }
    return {
      draft: {
        savedOn: typeof stored.savedOn === 'string' ? stored.savedOn : '',
        routineKey: typeof stored.routineKey === 'string' ? stored.routineKey : null,
        cards: [...cards.values()],
        ...(typeof stored.checked === 'object' && stored.checked !== null ? { checked: stored.checked } : {}),
      },
      damaged,
    }
  } catch {
    return { draft: null, damaged: true }
  }
}

/** 저장한 다음 날까지 둔다. 저장한 날을 읽을 수 없으면 기록의 날짜로 본다 */
function isExpired(key: string, savedOn: string | undefined): boolean {
  return (DATE.test(savedOn ?? '') ? savedOn! : (key.split(':')[2] ?? '')) < koreaDay(Date.now() - DAY_MS)
}

/** 한 자리를 읽는다. 지난 것은 지우기 전이라도 없는 것이다 — 지우는 것은 다음에 저장할 때라, 그 사이에 저장한 적이 있는지로 갈리면 안 된다 */
function readSlot(key: string): DraftRead {
  const read = parseDraft(localStorage.getItem(key))
  return read.draft && isExpired(key, read.draft.savedOn) ? { draft: null, damaged: false } : read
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
    return { draft: null, damaged: true }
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
 * @return 저장하지 못했으면 false. 전에 남긴 것은 그대로 있다
 */
export function saveDraft({ userId, performedOn, kind, routineKey }: DraftSlot, cards: ExerciseCard[]): boolean {
  const draft: Draft = {
    savedOn: serverToday(),
    routineKey,
    cards: cards.map((card) => ({ ...card, rows: card.rows.filter((row) => row.savedId === null) })),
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
