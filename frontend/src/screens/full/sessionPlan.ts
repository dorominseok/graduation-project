import type { CardRef, LastPerformance, MeasureType, Routine, RoutineItem, SetInGroup, WorkoutSession } from '../../api/types'
import { activeItems, repRangeLabel } from '../routine/format.ts'
import { isRecorded } from './bodyWeight.ts'
import { readRir } from './rir.ts'
import type { UnsavedRir } from './rir.ts'
import { roundRank } from './rounds.ts'
import type { Draft } from './sessionDraft.ts'

/**
 * 기록 화면의 카드 만들기 — 체크한 세트 + 루틴의 남은 계획 + 브라우저 임시 저장({@link Draft}).
 *
 * <p>계획 줄은 서버에 저장하지 않는다. 루틴 계획은 `routine_items`에 있으니 열 때마다 "계획 − 체크한
 * 세트"로 다시 만들고, 루틴 밖에서 추가한 종목과 체크 전에 고친 값은 브라우저에만 둔다.
 * 계획이 `workout_sets`에 섞이지 않아야 분석이 하지 않은 운동을 세지 않는다.
 */

/** 화면에만 있는 세트 행. 완료 체크를 해야 서버로 간다. */
export interface SetRow {
  /** 멱등 키이자 React key. 완료 체크 시점이 아니라 행을 만들 때 미리 만든다 */
  clientSetId: string
  weightKg: number | null
  reps: number | null
  durationSec: number | null
  isWarmup: boolean
  /** 실패 세트의 목표 횟수(결정 기록 D-15). 있으면 실패 세트 — reps는 해낸 횟수이고 목표보다 적다 */
  targetReps: number | null
  /**
   * 세트 사이 쉬는 시간. 서버에는 보내지 않는다 — 기록이 아니라 운동 중에만
   * 쓰는 타이머 값이고, workout_sets에 그 칸이 없다.
   */
  restSec: number
  /** 저장된 세트의 서버 id. null이면 아직 계획 행이다 */
  savedId: number | null
  /** 저장된 시각(서버). 체크를 풀었다 다시 하면 같은 {@code clientSetId}로 시각만 바뀐다 */
  recordedAt: string | null
  /** 체크를 푼 세트. 서버에서는 지웠지만 값이 정해져 있던 세트라, 다시 체크하면 체중(없으면 없는 대로)을 그대로 쓴다(D-33) */
  wasSaved: boolean
  /**
   * 사용자가 적거나 더한 줄. 루틴의 세트 수가 줄어도 빼지 않는다(결정 기록 D-42). 값으로는 알 수 없다 — 채워 둔 숫자를 그대로 다시 적을
   * 수도, 다섯 세트를 똑같이 적을 수도 있다. 앱이 채운 줄은 false다
   */
  edited: boolean
  /**
   * 그때의 몸무게(맨몸·중량 맨몸·어시스트 종목, 결정 기록 D-26). 계획 행은 비워 두고 체크할 때 체중 칸의 값을 담는다. 체크 전에
   * 칸에 적으면 여기 남는다. 저장된 세트에 없으면 모르는 것이다 — 다른 값으로 메워 계산하지 않는다
   */
  bodyWeightKg: number | null
  /** 직접 적은 RIR(결정 기록 D-45). 실패·워밍업으로 바꿔도 남아 있다. null은 적지 않은 것이고 0과 다르다 */
  manualRir: number | null
  /** 실패로 표시해 RIR 0이 적용되는지. 실패 세트인지는 {@code targetReps}가 가린다 */
  toFailure: boolean
  /** 저장된 세트에서 저장하지 못한 RIR. {@code manualRir}은 서버가 확인해 준 값 그대로다 */
  unsavedRir?: UnsavedRir
}

/**
 * 카드 하나 — (종목, 회차). 하루 기록 안을 회차로 나누면(결정 기록 D-22) 같은 종목도 회차가 다르면 카드가 따로다.
 */
export interface ExerciseCard {
  exerciseId: number
  /** 하루 기록 안의 회차. 나누지 않았으면 1, 0은 GTG */
  round: number
  name: string
  measureType: MeasureType
  rows: SetRow[]
  /** 그날 루틴의 종목이면 "4세트 × 8~12회". 루틴 밖 종목은 null */
  routineTarget: string | null
}

/** 루틴에서 빠져 화면에 없는 카드. 그 종목이 루틴에 돌아오거나 직접 다시 넣으면 적어 둔 줄을 꺼낸다(결정 기록 D-42) */
export interface ParkedCard extends ExerciseCard {
  /** 빠질 때의 계획 세트 수. 돌아오면 이것과 견줘 바뀐 만큼만 고친다 */
  planned: number
}

/** 화면의 카드와, 화면에는 없지만 임시 저장에 함께 남길 카드. 한쪽에서 빼서 다른 쪽에 넣으므로 늘 같이 바꾼다 */
export interface Board {
  cards: ExerciseCard[]
  parked: ParkedCard[]
}

export const DEFAULT_REST_SEC = 90

/** 하루에 나눌 수 있는 회차 수. 서버(V23)와 같다 */
export const MAX_ROUND = 20

/** 카드를 가리키는 열쇠 */
export function cardKey(card: { exerciseId: number; round: number }): string {
  return `${card.exerciseId}:${card.round}`
}

/** 회차 순으로 세운다(GTG는 맨 뒤). 회차 안의 순서는 그대로다(안정 정렬) */
export function byRound<T extends { round: number }>(cards: T[]): T[] {
  return [...cards].sort((a, b) => roundRank(a.round) - roundRank(b.round))
}

export function emptyRow(): SetRow {
  return {
    clientSetId: crypto.randomUUID(),
    weightKg: null,
    reps: null,
    durationSec: null,
    isWarmup: false,
    targetReps: null,
    restSec: DEFAULT_REST_SEC,
    savedId: null,
    recordedAt: null,
    wasSaved: false,
    edited: false,
    bodyWeightKg: null,
    manualRir: null,
    toFailure: false,
  }
}

/**
 * 직전 기록의 세트로 계획 행을 만든다. 저장 전이라 id는 새로 만든다.
 * 지난번 실패 세트는 목표 횟수의 메인 세트로 채운다 — 다시 도전하는 자리다(결정 기록 D-15).
 */
export function rowsFromLast(sets: LastPerformance['sets']): SetRow[] {
  return sets.map((set) => ({
    ...emptyRow(),
    weightKg: set.weightKg,
    reps: set.targetReps ?? set.reps,
    durationSec: set.durationSec,
    isWarmup: set.isWarmup,
  }))
}

/** 저장된 세트의 RIR. 모르는 서버이거나 답이 규칙과 맞지 않으면 보이지 않는다 — 짐작해서 채우지 않는다 */
function savedRir(group: WorkoutSession['exercises'][number], set: SetInGroup): Pick<SetRow, 'manualRir' | 'toFailure'> {
  const rir = readRir({ measureType: group.measureType, round: group.round ?? 1 }, set)
  if (rir.state === 'known') return { manualRir: rir.manualRir, toFailure: rir.toFailure }
  if (rir.state === 'unreadable') console.error('세트의 RIR을 읽지 못했다', set.id)
  return { manualRir: null, toFailure: false }
}

/** 그날 기록의 저장된 세트를 카드로 */
export function savedCards(session: WorkoutSession): ExerciseCard[] {
  return session.exercises.map((group) => ({
    exerciseId: group.exerciseId,
    round: group.round ?? 1,
    name: group.exerciseName,
    measureType: group.measureType,
    routineTarget: null,
    rows: group.sets.map((set) => ({
      clientSetId: set.clientSetId,
      weightKg: set.weightKg,
      reps: set.reps,
      durationSec: set.durationSec,
      isWarmup: set.isWarmup,
      targetReps: set.targetReps,
      restSec: DEFAULT_REST_SEC,
      savedId: set.id,
      recordedAt: set.recordedAt,
      wasSaved: false,
      edited: false,
      bodyWeightKg: set.bodyWeightKg ?? null,
      ...savedRir(group, set),
    })),
  }))
}

function routineTargetOf(item: RoutineItem): string {
  return `${item.plannedSets}세트 × ${repRangeLabel(item)}`
}

/** 루틴의 모양. 카드와 함께 적어 두고, 다음에 맞출 때 종목마다 무엇이 바뀌었는지 견준다({@link fitRoutine}) */
export function routineKeyOf(routine: Routine | null): string | null {
  if (!routine) return null
  return `${routine.id}/${activeItems(routine)
    .map((item) => `${item.id}:${item.exerciseId}:${item.plannedSets}`)
    .join(',')}`
}

/** 그 모양에 적힌 종목별 계획 세트 수. 다른 루틴의 것이면 비었다 */
function plannedIn(routineKey: string | null, routine: Routine): Map<number, number> {
  const [id, items = ''] = routineKey?.split('/') ?? []
  if (id !== String(routine.id)) return new Map()
  return new Map(items.split(',').map((item) => item.split(':').map(Number)).map(([, exerciseId, sets]) => [exerciseId, sets]))
}

/** 그 종목의 직전 기록을 읽는 함수. 없거나 못 읽으면 null */
type LastOf = (exerciseId: number) => Promise<LastPerformance | null>
/** 종목별 직전 기록 */
export type Lasts = Map<number, LastPerformance | null>

/** 루틴 항목의 카드 자리. 오늘의 루틴은 1회차다 */
function placeOf(item: RoutineItem): string {
  return cardKey({ exerciseId: item.exerciseId, round: 1 })
}

/** 계획과 견주는 세트 수. 워밍업은 세지 않는다 */
function setCount(rows: SetRow[]): number {
  return rows.filter((row) => !row.isWarmup).length
}

/** 새로 채울 루틴 종목의 직전 기록. 이어서 채울 줄이 있는 종목은 읽지 않는다 */
export async function lastsFor(routine: Routine, { cards, parked }: Board, lastOf: LastOf): Promise<Lasts> {
  const filled = new Set([...cards, ...parked].filter((card) => setCount(card.rows) > 0).map(cardKey))
  const items = activeItems(routine).filter((item) => !item.firstTime && !filled.has(placeOf(item)))
  return new Map(await Promise.all(items.map(async (item) => [item.exerciseId, await lastOf(item.exerciseId)] as const)))
}

/** 직전 기록의 본세트로 채운 계획 행. 세트가 더 필요하면 마지막 세트를 잇고, 직전 기록이 없으면 빈 칸이다 */
function rowsFromHistory(count: number, last: LastPerformance | null | undefined): SetRow[] {
  const working = last?.sets.filter((set) => !set.isWarmup) ?? []
  return Array.from({ length: count }, (_, i) =>
    working.length > 0 ? rowsFromLast([working[Math.min(i, working.length - 1)]])[0] : emptyRow(),
  )
}

/**
 * 하던 줄을 이어 늘린 계획 행. 무게 · 횟수 · 휴식만 잇는다 — 번호 · 저장된 것 · 체크를 푼 것 · 체중 · RIR · 직접 적었다는 표시는 그
 * 줄의 것이다. 실패 세트는 목표 횟수로 잇는다({@link rowsFromLast}와 같다)
 */
function rowAfter({ weightKg, reps, targetReps, durationSec, restSec }: SetRow): SetRow {
  return { ...emptyRow(), weightKg, reps: targetReps ?? reps, durationSec, restSec }
}

/**
 * "+ 세트 추가"로 더하는 줄. 보통 같은 무게로 이어가므로 바로 앞 줄을 잇고, 워밍업 뒤면 워밍업이다. 실패 세트 뒤는 목표 횟수의
 * 메인 세트다. RIR과 실패는 그 세트를 하고 나서 적는 것이라 잇지 않는다
 */
export function addedRow(last: SetRow | undefined): SetRow {
  if (!last) return { ...emptyRow(), edited: true }
  return {
    ...rowAfter(last),
    isWarmup: last.isWarmup,
    edited: true,
    // 저장된 세트의 체중은 잇지 않는다. 체중 칸에 보이는 값이 들어간다
    bodyWeightKg: isRecorded(last) ? null : last.bodyWeightKg,
  }
}

/** 같은 날 다른 회차에서 한 종목을 또 넣을 때의 줄. 체중은 새 카드의 체중 칸이 정한다 */
export function rowsFromSameDay(rows: SetRow[]): SetRow[] {
  return rows.map((row) => ({ ...rowAfter(row), isWarmup: row.isWarmup }))
}

/** 루틴 항목 하나를 카드로. 이미 있는 줄은 그대로 두고, 모자란 만큼 직전 기록으로 채운다 */
function routineCard(item: RoutineItem, rows: SetRow[], lasts: Lasts): ExerciseCard {
  return {
    exerciseId: item.exerciseId,
    round: 1,
    name: item.exerciseName,
    measureType: item.measureType,
    routineTarget: routineTargetOf(item),
    rows: [...rows, ...rowsFromHistory(Math.max(0, item.plannedSets - setCount(rows)), lasts.get(item.exerciseId))],
  }
}

/** 앱이 채운 줄만 뒤에서부터 {@code count}개까지 뺀다. 체크했거나 체크를 풀었거나 직접 적은 줄은 값이 서로 같아도 남긴다 */
function withoutSpare(rows: SetRow[], count: number): SetRow[] {
  const spare = rows.filter((row) => row.savedId === null && !row.wasSaved && !row.edited && !row.isWarmup).slice(-count)
  return rows.filter((row) => !spare.includes(row))
}

/**
 * 카드에 지금 계획을 입힌다. 계획이 {@code planned}에서 바뀐 만큼만 고치고, 더할 때는 계획을 넘지 않게, 뺄 때는 계획보다 모자라지
 * 않게 한다 — 직접 더하거나 지운 세트가 남고, 5 → 3 → 5로 되돌려도 줄이 쌓이지 않는다
 */
function withPlan(card: ExerciseCard, item: RoutineItem, planned: number, lasts: Lasts): ExerciseCard {
  const { rows } = card
  const change = item.plannedSets - planned
  // 뺐다가 직접 다시 넣은 카드다. 계획이 그대로면 루틴 밖 종목으로 둔다
  if (change === 0 && card.routineTarget === null) return card
  const target = routineTargetOf(item)
  const fitted = card.routineTarget === target ? card : { ...card, routineTarget: target }
  const short = item.plannedSets - setCount(rows)
  if (change < 0 && short < 0) return { ...fitted, rows: withoutSpare(rows, Math.min(-change, -short)) }
  if (change <= 0 || short <= 0) return fitted
  const count = Math.min(change, short)
  const last = rows.filter((row) => !row.isWarmup).at(-1)
  const more = last ? Array.from({ length: count }, () => rowAfter(last)) : rowsFromHistory(count, lasts.get(item.exerciseId))
  return { ...fitted, rows: [...rows, ...more] }
}

/**
 * 카드를 지금 루틴에 맞춘다(결정 기록 D-42). 화면을 열 때와, 연 뒤에 루틴이 늦게 저장됐을 때 같은 규칙이다. 무엇이 바뀌었는지는
 * 종목마다 본다. 적어 둔 값은 루틴 항목이 아니라 종목의 것이라, 항목 번호가 아니라 종목으로 견준다(한 루틴에 같은 종목은 하나뿐이다).
 *
 * <ul>
 *   <li>그대로인 종목, 루틴 밖 종목, 다른 회차, GTG — 손대지 않는다.</li>
 *   <li>세트 수가 바뀐 종목 — 바뀐 만큼만 줄을 더하거나 뺀다({@link withPlan}).</li>
 *   <li>루틴에서 빠지거나 교체된 종목 — 체크한 세트만 화면에 남기고, 나머지 줄은 보관한다. 다른 종목으로 옮기지 않는다.</li>
 *   <li>루틴에 돌아온 종목 — 보관한 줄을 꺼내, 빠진 적이 없는 것처럼 맞춘다.</li>
 *   <li>새로 들어온 종목 — 루틴에서 바로 앞 종목의 뒤에 끼운다.</li>
 *   <li>여기서 뺀 종목 — 되살리지 않는다. {@code restoreRoutine}이면 맨 뒤에 새로 채워 붙인다.</li>
 * </ul>
 *
 * @param madeFrom 카드를 만든 루틴의 모양
 * @param isKept 루틴에서 빠졌어도 화면에 그대로 둘 카드 — 빠진 것을 모르고 적던 것
 */
export function fitRoutine(
  board: Board,
  routine: Routine,
  madeFrom: string | null,
  lasts: Lasts,
  { restoreRoutine = false, isKept = () => false }: { restoreRoutine?: boolean; isKept?: (card: ExerciseCard) => boolean } = {},
): Board {
  const before = plannedIn(madeFrom, routine)
  const items = activeItems(routine)
  const itemOf = new Map(items.map((item) => [placeOf(item), item]))
  const parked = new Map(board.parked.map((card) => [cardKey(card), card]))

  /** 보관한 줄이 있으면 꺼내, 빠진 적이 없는 것처럼 맞춘다. 화면에 있는 줄이 먼저다 — 그 뒤에 적은 것이다 */
  const fit = (item: RoutineItem, card: ExerciseCard | null): ExerciseCard => {
    const left = parked.get(placeOf(item))
    parked.delete(placeOf(item))
    if (left) {
      const { planned, ...away } = left
      return withPlan({ ...away, rows: joinRows(card?.rows ?? [], away.rows) }, item, planned, lasts)
    }
    return card ? withPlan(card, item, before.get(item.exerciseId) ?? 0, lasts) : routineCard(item, [], lasts)
  }

  const cards = board.cards.flatMap((card) => {
    const item = itemOf.get(cardKey(card))
    if (item) return [fit(item, card)]
    if (card.routineTarget === null) return [card]
    if (isKept(card)) return [{ ...card, routineTarget: null }]
    const saved = card.rows.filter((row) => row.savedId !== null)
    if (card.rows.length > 0) {
      const planned = before.get(card.exerciseId) ?? 0
      parked.set(cardKey(card), { ...card, rows: card.rows.filter((row) => row.savedId === null), planned })
    }
    return saved.length > 0 ? [{ ...card, routineTarget: null, rows: saved }] : []
  })

  items.forEach((item, index) => {
    const indexOf = (it: RoutineItem) => cards.findIndex((card) => cardKey(card) === placeOf(it))
    const isRemovedHere = before.has(item.exerciseId)
    if (indexOf(item) >= 0 || (isRemovedHere && !restoreRoutine)) return
    const ahead = items.slice(0, index).map(indexOf).filter((at) => at >= 0).at(-1)
    cards.splice(isRemovedHere ? cards.length : (ahead ?? -1) + 1, 0, fit(item, null))
  })
  return { cards: byRound(cards), parked: [...parked.values()] }
}

/** 줄을 잇는다. 이미 있는 줄은 다시 넣지 않는다 */
function joinRows(rows: SetRow[], more: SetRow[]): SetRow[] {
  const shown = new Set(rows.map((row) => row.clientSetId))
  return [...rows, ...more.filter((row) => !shown.has(row.clientSetId))]
}

/**
 * 직접 고른 종목을 넣는다. 루틴에서 빠질 때 보관한 줄이 있으면 그것으로 채운다 — 오늘 그 종목에 적어 둔 것이라 직전 기록보다 가깝다.
 * 같은 카드(종목, 회차)가 이미 있으면 그대로다. 연달아 고른 요청이 겹쳐도 카드가 둘이 되지 않게
 */
export function addCard(board: Board, card: ExerciseCard): Board {
  const isSame = (it: ExerciseCard) => cardKey(it) === cardKey(card)
  if (board.cards.some(isSame)) return board
  const left = board.parked.find(isSame)
  return {
    cards: byRound([...board.cards, left && left.rows.length > 0 ? { ...card, rows: left.rows } : card]),
    parked: board.parked.filter((it) => it !== left),
  }
}

/** 기록 화면에서 뺀 카드를 지운다. 직접 지운 것이라 보관한 줄도 남기지 않는다 */
export function dropCard({ cards, parked }: Board, key: string): Board {
  return { cards: cards.filter((card) => cardKey(card) !== key), parked: parked.filter((card) => cardKey(card) !== key) }
}

/**
 * 사용자가 끌어서 정한 순서(서버의 `cardOrder`)대로 놓는다. 거기 없는 카드는 뒤에 지금 순서대로.
 * 임시 저장이 있으면 그 순서가 이미 이 기기에서 정한 것이라 쓰지 않는다 — 다른 기기에서 열거나 지난 기록을 열 때 쓴다
 */
function byCardOrder(cards: ExerciseCard[], order: CardRef[] | undefined): ExerciseCard[] {
  if (!order || order.length === 0) return cards
  const rank = new Map<string, number>()
  order.forEach((card, index) => {
    if (!rank.has(cardKey(card))) rank.set(cardKey(card), index)
  })
  // 정렬은 안정적이라 순서에 없는 카드끼리는 지금 순서가 지켜진다
  const rankOf = (card: ExerciseCard) => rank.get(cardKey(card)) ?? Number.MAX_SAFE_INTEGER
  return [...cards].sort((a, b) => rankOf(a) - rankOf(b))
}

/**
 * 카드를 만든다.
 *
 * <ol>
 *   <li>임시 저장이 있으면 — 임시 저장의 순서 · 줄에 저장된 세트를 끼우고, 지금 루틴에 맞춘다({@link fitRoutine}).</li>
 *   <li>없으면 — 루틴 종목(루틴 순서) → 루틴 밖에서 체크한 종목(한 순서).</li>
 * </ol>
 *
 * 어느 쪽이든 서버에 저장된 세트는 빠짐없이 들어간다. 다른 기기에서 체크한 세트도 보여야 한다.
 * 카드는 (종목, 회차)로 맞추고, 마지막에 회차 순으로 세운다.
 *
 * @param routine 읽지 못했으면 null. 임시 저장에 남은 계획을 그대로 쓴다
 * @param restoreRoutine "이 루틴으로 기록"을 눌러 들어왔으면, 기록 화면에서 뺀 루틴 종목을 뒤에 다시 붙인다
 */
export async function buildCards(
  session: WorkoutSession,
  routine: Routine | null,
  draft: Draft | null,
  lastOf: LastOf,
  { restoreRoutine = false }: { restoreRoutine?: boolean } = {},
): Promise<Board> {
  const saved = new Map(savedCards(session).map((card) => [cardKey(card), card]))
  // 저장 응답이 오기 전에 화면을 떠나면 그 줄이 체크 전 상태로 임시 저장에 남는다. 서버에 있는 줄은
  // 빼서 같은 세트가 두 번 나오지 않게 한다
  const savedIds = new Set(session.exercises.flatMap((group) => group.sets.map((set) => set.clientSetId)))
  const unsaved = (rows: SetRow[]) => rows.filter((row) => !savedIds.has(row.clientSetId))
  const take = (key: string) => {
    const card = saved.get(key)
    saved.delete(key)
    return card?.rows ?? []
  }

  if (draft) {
    const left = draft.cards.map((card) => ({ ...card, rows: [...take(cardKey(card)), ...unsaved(card.rows)] }))
    const parked = (draft.parked ?? []).map((card) => ({ ...card, rows: unsaved(card.rows) }))
    if (!routine) return { cards: byRound([...left, ...saved.values()]), parked }
    // 여기서 뺐거나 깨져서 임시 저장에 없는데 체크한 세트는 있는 루틴 종목. 다시 붙일 때는 남은 계획까지 채운다
    const isBack = (item: RoutineItem) =>
      restoreRoutine && saved.has(placeOf(item)) && !parked.some((card) => cardKey(card) === placeOf(item))
    const back = activeItems(routine).filter(isBack).map((item) => ({ item, rows: take(placeOf(item)) }))
    const others = [...saved.values()]
    const lasts = await lastsFor(routine, { cards: [...left, ...others], parked }, lastOf)
    const cards = [...left, ...back.map(({ item, rows }) => routineCard(item, rows, lasts)), ...others]
    return fitRoutine({ cards: byRound(cards), parked }, routine, draft.routineKey, lasts, { restoreRoutine })
  }

  const lasts: Lasts = routine ? await lastsFor(routine, { cards: [], parked: [] }, lastOf) : new Map()
  const routineCards = routine ? activeItems(routine).map((item) => routineCard(item, take(placeOf(item)), lasts)) : []
  return { cards: byRound(byCardOrder([...routineCards, ...saved.values()], session.cardOrder)), parked: [] }
}

/**
 * 기록을 열지 못한 채 넣은 종목을, 뒤늦게 연 카드에 더한다. 비운 채로 바꾸면 남아 있던 계획이나 방금 넣은 것 중 하나가 사라진다.
 * 넣은 것이 없으면 연 그대로다
 */
export function mergeAdded(opened: Board, mine: ExerciseCard[]): Board {
  if (mine.length === 0) return opened
  const { cards, parked } = mine.reduce(addCard, opened)
  const added = new Map(mine.map((card) => [cardKey(card), card]))
  return {
    cards: cards.map((card) => {
      const same = added.get(cardKey(card))
      return same ? { ...card, rows: joinRows(card.rows, same.rows) } : card
    }),
    parked,
  }
}
