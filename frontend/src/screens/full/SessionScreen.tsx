import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { TouchEvent as ReactTouchEvent } from 'react'
import { BottomSheet, RestBar, SegmentedTabs, useRestTimer, useToast } from '../../components'
import type { ToastOptions } from '../../components'
import { authApi, boundToLogin, isApiError, isUnsure, routineApi, statsApi, workoutApi } from '../../api'
import type {
  Exercise,
  MeResponse,
  MuscleGroupKey,
  Routine,
  SessionIntensity,
  WorkoutSession,
} from '../../api'
import { useAuth } from '../../auth'
import { formatDuration, formatRest } from '../../app/dates'
import { paths } from '../../app/paths'
import { primeSound } from '../../app/restAlert'
import { routineSaving } from '../../app/routineSaving'
import { serverToday } from '../../app/today'
import {
  bodyWeightField,
  bodyWeightOf,
  cardStats,
  inProgressUntil,
  isInProgress,
  isRecorded,
  loadOf,
  newSetBodyWeight,
  takesTyped,
  usesBodyWeight,
} from './bodyWeight'
import type { BodyWeightField } from './bodyWeight'
import { ExercisePicker } from './ExercisePicker'
import type { PickerStep } from './ExercisePicker'
import { afterDone, afterRemoved, DoneOrder, justDoneOf } from './justDone'
import type { LastDone } from './justDone'
import { lastPerformanceOf } from './lastPerformance'
import { NumberField } from './NumberField'
import { PickQueue } from './pickQueue'
import { previousRirOf } from './previousRir'
import { quickSetOf } from './quickRir'
import { QuickRirInput } from './QuickRirInput'
import { RestField } from './RestField'
import { acceptsRir, canWriteRir, isAutoZero, rirFailure } from './rir'
import { RirAutoZero, RirPicker, RirTag } from './RirPicker'
import rirStyles from './rir.module.css'
import { rirSettingsOf } from './rirSettings'
import { GTG_ROUND, roundLabel, roundRank } from './rounds'
import { planSourceOf, readDraft, saveDraft } from './sessionDraft'
import type { DraftSlot } from './sessionDraft'
import { describeSet, trimNumber } from './setFormat'
import {
  addCard,
  addedRow,
  buildCards,
  cardKey,
  dropCard,
  emptyRow,
  fitRoutine,
  lastsFor,
  MAX_ROUND,
  mergeAdded,
  routineKeyOf,
  rowsFromLast,
  rowsFromSameDay,
  savedCards,
} from './sessionPlan'
import type { Board, ExerciseCard, Lasts, SetRow } from './sessionPlan'
import { cardToRemove, isAnswerable } from './sessionSheet'
import type { Sheet } from './sessionSheet'
import { kindChange, kindOf } from './setKind'
import type { SetKind } from './setKind'
import { SetSaver } from './setSaver'
import type { RirResult, SetView } from './setSaver'
import { changeFor, fieldsOf, uncheckedRow } from './setSync'
import type { Field, SetCard, SetValues } from './setSync'
import { dropRirs, isFirstUnsupported, keepRir, keptRirs, leftRirs, rirSupported, withUnsaved } from './unsavedRir'
import { useDock, useHasRoom } from './useDock'
import { useDragReorder } from './useDragReorder'
import styles from './session.module.css'

/** 줄에서 고치는 값 — 실패 세트의 목표를 지우는 것(null)은 서버에 0으로 보낸다 */
type RowChange = Partial<Omit<SetValues, 'bodyWeightKg'>>

/** 세트를 저장하고 고치는 곳. 화면을 떠나도 보낸 것은 이어지고, 돌아왔을 때 끝나길 기다렸다 읽어야 해서 화면 밖에 둔다 */
const saver = new SetSaver(workoutApi)
const doneOrder = new DoneOrder()
/** 기록을 열 때 앞서 보낸 저장(세트·루틴)을 기다리는 시간. 넘으면 먼저 연다 */
const SAVE_WAIT_MS = 3000

/** 임시 저장을 못 한다고 알렸는지. 저장 공간이 없으면 고칠 때마다 실패하므로 앱을 켠 동안 한 번만 알린다 */
let draftFailureTold = false

/** 열어서 만든 기록과 카드 */
interface OpenedRecord extends Board {
  session: WorkoutSession
  /** 임시 저장할 자리. 로그인이 풀렸으면 없다 */
  slot: DraftSlot | null
  /** 남아 있던 것을 다 되살렸는지. 아니면 사용자가 손대기 전에는 임시 저장을 덮지 않는다 */
  complete: boolean
  /** 루틴을 읽지 못했고 여기 남은 계획도 없다 */
  routineError: unknown
  /** 계획을 채우며 읽은 직전 기록 */
  lasts: Lasts
}

/** 고치기 전의 루틴으로 연 기록과, 그 뒤에 저장된 루틴 */
interface Outdated {
  record: OpenedRecord
  slot: DraftSlot
  routine: Routine
  lasts: Lasts
  /** 연 자리. 다른 날로 옮기는 중이면 달라진다 */
  place: object | null
}

const KIND_LABEL: Record<SetKind, string> = { MAIN: '메인 세트', WARMUP: '워밍업 세트', FAIL: '실패 세트' }
const KIND_COLOR: Record<SetKind, string> = { MAIN: '', WARMUP: styles.kindWarmup, FAIL: styles.kindFail }

/** 지표를 낼 수 없는 까닭 */
const MISSING_LABEL = { bodyWeight: '체중 미입력', assist: '보조 무게 미입력' } as const

/** 체중 칸 옆 안내. 체중이 빠진 세트가 있는지, 여기 적으면 어떻게 되는지 */
function bodyWeightHint({ value, mixed, missing }: BodyWeightField, inProgress: boolean): string[] {
  if (mixed && missing === 0) return ['세트마다 달라요', '적으면 모두 바뀌어요']
  if (!mixed && value == null) return [inProgress ? '적으면 무게·볼륨에 들어가요' : '그때 체중을 적으면 계산해요']
  return missing > 0 ? [`${missing}세트 미입력`] : []
}

const FIELD_LABEL = { weightKg: '중량', reps: '횟수', durationSec: '시간' } as const
const FIELD_UNIT = { weightKg: 'kg', reps: '회', durationSec: '초' } as const

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

/** 원판 한 쌍이 보통 2.5kg다. 헬스장에서 실제로 올릴 수 있는 단위로 움직인다 */
const STEP_WEIGHT = 2.5
const STEP_REST = 30
/** 저장된 줄이 초록으로 물들어 있는 시간 */
const FLASH_MS = 600
/** RIR을 고른 것이 보이게 두었다가 접기까지 */
const RIR_CLOSE_MS = 280
/** 접히면 아래 줄이 올라온다. 그 자리를 잇달아 누른 탭이 다음 세트를 완료하거나 지우지 않게 받지 않는 시간 */
const RIR_QUIET_MS = 350

/** 펼친 자리가 화면 아래나 휴식 띠에 가리면 그만큼만 올린다. 붙을 때 한 번만 부르게 밖에 둔다 */
const showWhole = (node: HTMLElement | null) => node?.scrollIntoView({ block: 'nearest' })
/** 줄의 RIR 버튼을 찾는 이름 */
const rirTagId = (clientSetId: string) => `rir-${clientSetId}`

/**
 * 종목 화면을 옆으로 밀어 이전·다음 종목으로(사용자 요청, 2026-11-18). 위아래 스크롤하다 살짝 옆으로 간 것을
 * 넘기기로 읽지 않게, 충분히 길고(가로 60px) 가로가 세로의 1.5배 넘고 빠른(0.8초 안) 밀기만 받는다.
 * 화면 양 끝은 비운다 — 아이폰 사파리와 안드로이드 제스처 내비게이션의 "뒤로" 밀기 자리다.
 */
const SWIPE_MIN_PX = 60
const SWIPE_RATIO = 1.5
const SWIPE_MAX_MS = 800
const SWIPE_EDGE_PX = 24

/** 로컬 날짜를 YYYY-MM-DD로. toISOString은 UTC로 바꿔 하루가 밀린다 */
function toDateString(date: Date): string {
  return date.toLocaleDateString('sv-SE')
}

function shiftDate(key: string, delta: number): string {
  const [year, month, day] = key.split('-').map(Number)
  return toDateString(new Date(year, month - 1, day + delta))
}

/** "2026-11-28T19:12:03+09:00" → "오후 7:12" */
function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })
}

function formatDayLabel(key: string): string {
  const [year, month, day] = key.split('-').map(Number)
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()]
  return `${month}월 ${day}일 (${weekday})`
}

/**
 * 하루 기록.
 *
 * <p>두 단계다. 목록에서는 그날 무슨 종목을 했는지만 보고, 종목을 누르면 그 종목의 세트만 남는다 —
 * 한 화면에 모든 세트를 펼치면 어느 줄을 누르는지 알 수 없다.
 *
 * <p>시작·종료가 없다. 들어오면 그날 기록을 열고(없으면 서버가 만든다), 체크한 세트가 그
 * 자리에서 쌓인다. 세트 없이 나가면 빈 기록이 남지만 목록·달력·횟수에는 나오지 않는다.
 *
 * <p>오늘 루틴이 있으면 열 때마다 "체크한 세트 + 루틴의 남은 계획"으로 카드를 다시 만든다. 자정을 넘겨 이어서 하는 어제
 * 운동도 그렇다(결정 기록 D-40). 여기서 뺀 루틴 종목은 그날 계속 빠져 있다가, 루틴의 "이 루틴으로 기록"으로 들어오면 다시 나온다.
 */
export function SessionScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  // 처음 열 때만 본다. 날짜를 옮겨 다시 읽을 때는 뺀 종목을 되살리지 않는다
  const restoreRoutine = useRef((location.state as { fromRoutine?: boolean } | null)?.fromRoutine === true)
  // 종목 화면 밀기의 시작점. 넘길 수 없는 곳에서 시작했으면 비어 있다
  const swipeStart = useRef<{ x: number; y: number; at: number } | null>(null)
  // 종목을 넘긴 방향. 새 종목이 그쪽에서 밀려 들어온다. 목록에서 열 때는 없다
  const [slide, setSlide] = useState<'next' | 'prev' | null>(null)
  // 날짜를 옮긴 방향과 옮겨 갈 날. 그날 기록이 도착해 목록이 새로 그려질 때 그쪽에서 밀려 들어오고,
  // 한 번 돌면 지운다 — 종목 화면에 다녀와 목록이 다시 그려질 때 또 돌지 않게. 처음 열 때는 없다
  const [daySlide, setDaySlide] = useState<{ day: string; direction: 'next' | 'prev' } | null>(null)
  // 경로에 id가 있으면 지난 기록을 여는 것이고, 없으면 오늘 운동이다.
  const { sessionId: sessionIdParam } = useParams()
  const { user, applyUser, isSignedIn } = useAuth()
  const userId = user?.userId ?? null
  const rirSettings = rirSettingsOf(user)
  const { showToast: showToAnyone } = useToast()
  // 저장의 답은 이 화면을 떠난 뒤에도 온다. 그 사이 로그아웃했으면 알리지 않는다 — 앞 사람이 적던 RIR과 저장 실패가 로그인 화면이나 다음
  // 사람에게 뜬다. 저장하지 못한 것은 남아 있어서, 돌아와 기록을 열면 그 줄에 보인다
  const showToast = useCallback(
    (toast: ToastOptions) => {
      if (isSignedIn(userId)) showToAnyone(toast)
    },
    [isSignedIn, userId, showToAnyone],
  )

  // 어느 종목을 펼쳐 보고 있는지. 화면을 갈아끼우지 않고 URL만 바꾸므로
  // 입력 중이던 미저장 행이 그대로 남는다.
  const [params, setParams] = useSearchParams()
  const openedId = params.get('exercise')
  // 연 카드의 회차. 1회차는 주소에 적지 않는다(결정 기록 D-22). GTG는 round=0
  const roundParam = params.get('round')
  const openedRound = roundParam === null ? 1 : Number(roundParam)
  // 날짜를 들고 들어온 경우(달력, 날짜 이동). 없으면 오늘이다 — 자정을 넘긴 운동이면 서버가 어제로 잇는다
  const dateParam = params.get('date')
  // "이 루틴으로 기록"으로 왔으면 그 루틴의 날. 그날인 동안만 쓴다 — 어제 운동이 이어지는 중이어도 고른 루틴의 기록을 연다(D-40).
  // 주소에 두어 종목을 열거나 휴식 띠로 돌아와도 같은 기록이다. 날이 지난 주소로 다시 들어오면 없는 것과 같다
  const routineDay = params.get('routineDay')

  const [session, setSession] = useState<WorkoutSession | null>(null)
  // 카드와, 루틴에서 빠져 임시 저장에만 있는 카드(결정 기록 D-42). 둘 사이를 옮기는 것은 한 번에 바꾼다
  const [board, setBoard] = useState<Board>({ cards: [], parked: [] })
  const { cards, parked } = board
  const setCards = useCallback((change: (cards: ExerciseCard[]) => ExerciseCard[]) => {
    setBoard((prev) => {
      const next = change(prev.cards)
      return next === prev.cards ? prev : { ...prev, cards: next }
    })
  }, [])
  const [loading, setLoading] = useState(true)
  // 카드를 임시 저장할 자리. 기록을 열지 못했으면 없다 — 못 읽은 것을 빈 계획으로 저장하지 않게.
  // untouched는 아직 덮으면 안 되는 카드다. 이것 그대로면 저장하지 않고, 하나라도 바뀌면 저장한다
  const [draft, setDraft] = useState<{ slot: DraftSlot; loaded: ExerciseCard[]; untouched: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  // 펼친 세트와 방금 저장된 세트. 둘 다 clientSetId로 가리킨다.
  const [expandedId, setExpandedId] = useState<string | null>(null)
  /** 세트 종류 메뉴가 열린 줄 */
  const [kindMenuId, setKindMenuId] = useState<string | null>(null)
  const [flashId, setFlashId] = useState<string | null>(null)
  /** 줄 아래에서 RIR을 고르는 줄. 상세(expandedId)와 하나만 연다 */
  const [rirOpenId, setRirOpenId] = useState<string | null>(null)
  /** RIR을 방금 고른 줄. 잠깐 뒤에 접는다 */
  const [rirPicked, setRirPicked] = useState<{ clientSetId: string } | null>(null)
  const quietUntil = useRef(0)
  /** 휴식 타이머 위의 빠른 입력이 보이고 있는 세트 */
  const quickShown = useRef<string | null>(null)
  // 이 기록을 연 뒤 읽은 직전 기록(GTG 말고). 계획을 채우며 읽은 것을 직전 RIR 참고에도 쓴다 — 같은 것을 두 번 묻지 않는다
  const [lasts, setLasts] = useState<Lasts>(() => new Map())
  const addLasts = useCallback((more: Lasts) => setLasts((now) => new Map([...now, ...more])), [])
  const lastsAsked = useRef(new Set<number>())
  // 방금 완료한 세트. 그 세트에만 "+ RIR"을 보인다
  const [lastDone, setLastDone] = useState<LastDone | null>(null)

  // 휴식 타이머. 종목 상세를 보러 가도 이어지게 화면 밖(RestTimerProvider)에 있다
  const restTimer = useRestTimer()
  const dock = useDock()
  const hasRoom = useHasRoom()

  // 종목 고르기는 화면을 옮기지 않고 시트로 띄운다. 기록 화면이 살아 있어야
  // 아직 체크하지 않은 종목들이 그대로 남는다 — 루틴을 미리 세팅해두고
  // 하나씩 수행하는 흐름이 이걸로 가능해진다.
  //
  // 홈의 약점에서 "오늘 운동에 추가"로 들어오면(?pick=판정 부위) 그 부위 종목만 띄운 채
  // 시트를 연다. 무슨 종목이 있는지 구경하는 게 아니라 오늘 할 운동에 바로 넣는 길이다.
  const pickParam = params.get('pick') as MuscleGroupKey | null
  // 열린 창. 띄우는 것은 아래의 sheet다 — 가리키던 것이 화면에서 없어졌으면 닫는다
  const [askedSheet, setSheet] = useState<Sheet | null>(pickParam !== null ? { kind: 'picker' } : null)
  const closeSheet = () => setSheet(null)
  const [pickerStep, setPickerStep] = useState<PickerStep>(() =>
    pickParam
      ? { category: null, group: null, muscleGroup: pickParam, muscleLabel: params.get('pickLabel') ?? undefined }
      : { category: null, group: null },
  )

  // ⋮ → 회차 추가·GTG 추가로 연 빈 회차. 종목을 넣기 전에는 이 화면에만 있다 — 세트가 생기면 서버에 그 회차로 저장된다
  const [extraRounds, setExtraRounds] = useState<number[]>([])
  // 회차 탭에서 고른 회차. 고르지 않았으면(처음 열 때, 날짜를 옮겼을 때) 마지막 회차다
  const [selectedRound, setSelectedRound] = useState<number | null>(null)

  // 일괄 수정에서 고른 세트와 넣을 값
  const [batchPicked, setBatchPicked] = useState<Record<string, boolean>>({})
  const [batchPrimary, setBatchPrimary] = useState(0)
  const [batchReps, setBatchReps] = useState(0)

  // 그날 추정 1RM. 세트가 저장·수정·삭제될 때마다 다시 읽는다 —
  // 화면에서 Epley를 계산하면 서버와 공식이 둘이 된다.
  const [intensity, setIntensity] = useState<SessionIntensity | null>(null)
  const [statsVersion, setStatsVersion] = useState(0)
  const bumpStats = () => setStatsVersion((v) => v + 1)

  // 저장을 기다린 뒤에 그 사이 고친 값을 보려고 — 기다리는 함수가 잡고 있는 cards는 누를 때의 것이다
  const boardRef = useRef(board)
  useEffect(() => {
    boardRef.current = board
  }, [board])
  // 프로필에 보내는 중인 체중. 답이 오기 전에 연 다음 카드에도 방금 적은 값을 채운다
  const [sendingWeight, setSendingWeight] = useState<number | null>(null)
  const profileLine = useRef<Promise<void>>(Promise.resolve())
  // 서버에서 지우는 중인 줄과 카드. 응답을 기다리는 동안 또 눌러도 다시 보내지 않는다
  const removing = useRef(new Set<string>())

  const fail = useCallback(
    (err: unknown) => {
      if (!isApiError(err)) throw err
      showToast({ message: err.message, tone: 'danger' })
    },
    [showToast],
  )

  // 시트를 연 뒤에는 주소에서 지운다. 남겨두면 새로고침할 때마다 시트가 다시 열린다
  useEffect(() => {
    if (!pickParam) return
    const next = new URLSearchParams(params)
    next.delete('pick')
    next.delete('pickLabel')
    setParams(next, { replace: true })
  }, [pickParam, params, setParams])

  // "이 루틴으로 기록"으로 들어온 표시는 한 번만 쓴다. 브라우저가 방문 기록에 들고 있어서, 두면 새로고침할 때마다 뺀 종목이 돌아온다
  const { search, state: entryState } = location
  useEffect(() => {
    if (entryState?.fromRoutine) navigate({ search }, { replace: true, state: null })
  }, [entryState, search, navigate])

  /**
   * 그날 기록을 읽어 카드를 만든다. id로 들어왔으면 그 기록, 아니면 날짜(없으면 서버가 고른 오늘)의 기록이다. 계획은 지금 하는
   * 운동에만 펼치고, 지난 날은 한 것만 보인다({@link planSourceOf})
   */
  const openRecord = useCallback(async (): Promise<OpenedRecord> => {
    // 서버가 고르기 전의 시각으로 본다. 답을 기다리는 사이 30분이 지나 서버와 갈리지 않게
    const now = new Date()
    const today = serverToday()
    const day = dateParam ?? (routineDay === today ? today : null)
    const opened = sessionIdParam
      ? await workoutApi.getSession(Number(sessionIdParam))
      : await workoutApi.openDay(day ? { performedOn: day } : {})
    const { performedOn, routineId } = opened
    const savedOnly: Board = { cards: savedCards(opened), parked: [] }
    const lasts: Lasts = new Map()
    if (userId === null) return { session: opened, ...savedOnly, slot: null, complete: false, routineError: null, lasts }

    const plan = readDraft(userId, performedOn, 'plan')
    const source = planSourceOf(opened, plan.draft, now)
    const left = source === null ? readDraft(userId, performedOn, 'record') : plan
    let routine: Routine | null = null
    let routineError: unknown = null
    if (routineId !== null && source === 'routine') {
      routine = await routineApi.get(routineId).catch((err: unknown) => {
        routineError = err
        return null
      })
    }
    // 루틴을 읽지 않았으면 여기 남은 그 루틴의 계획을 그대로 쓴다
    const leftKey = left.draft?.routineKey?.startsWith(`${routineId}/`) ? left.draft.routineKey : null
    const lastOf = async (exerciseId: number) => {
      const last = await lastPerformanceOf(exerciseId)
      lasts.set(exerciseId, last)
      return last
    }
    const built = await buildCards(opened, routine, left.draft, lastOf, {
      // 카드째 깨진 것이 있으면 여기 없는 루틴 종목을 뺀 것으로 보지 않는다
      restoreRoutine: (restoreRoutine.current && performedOn === routineDay) || left.cardLost,
    }).catch((err: unknown) => {
      console.error('카드 만들기 실패', err)
      return null
    })
    for (const [clientSetId, rir] of leftRirs(opened, left.draft)) keepRir(userId, clientSetId, rir)
    const { board: marked, saved } = withUnsaved(built ?? { ...savedOnly, parked: left.draft?.parked ?? [] }, opened, keptRirs(userId))
    dropRirs(userId, saved)
    return {
      session: opened,
      ...marked,
      slot: { userId, performedOn, kind: source === null ? 'record' : 'plan', routineKey: routine ? routineKeyOf(routine) : leftKey },
      complete:
        built !== null && source !== null && !left.damaged && (routineId === null || routine !== null || leftKey !== null),
      routineError: leftKey === null ? routineError : null,
      lasts,
    }
  }, [sessionIdParam, dateParam, routineDay, userId])

  // 지금 보려는 기록. 다른 날로 옮기거나 화면을 떠나면 바뀐다 — 그 뒤에 온 답은 화면에 쓰지 않는다
  const place = useRef<object | null>(null)
  // 화면에 있는 카드의 기록과, 여는 중인 요청. 상태는 다음에 그릴 때 바뀌어서 기다리는 함수가 바로 볼 수 없다
  const shown = useRef<OpenedRecord | null>(null)
  const opening = useRef<Promise<WorkoutSession> | null>(null)
  // 고른 종목은 고른 순서대로, 고른 그 기록에만 넣는다
  const [picks] = useState(() => new PickQueue())
  const [outdated, setOutdated] = useState<Outdated | null>(null)

  /** 연 기록을 화면에 놓는다. {@code keepAdded}면 기록 없이 넣어 둔 종목을 남긴다 */
  const put = useCallback(
    (next: OpenedRecord, keepAdded: boolean) => {
      // 연 회차와 고른 회차는 그 기록의 것이다. 같은 기록을 다시 놓을 때는 그대로 둔다
      const isMoved = shown.current !== null && shown.current.session.id !== next.session.id
      restoreRoutine.current = false
      shown.current = next
      // 기록·카드를 한 번에 바꾼다. 날짜를 옮길 때 기록만 먼저 바뀌면 앞 날짜의 카드가
      // 새 날짜의 임시 저장으로 써진다
      setSession(next.session)
      setDraft(next.slot && { slot: next.slot, loaded: next.cards, untouched: !next.complete })
      const opened: Board = { cards: next.cards, parked: next.parked }
      setBoard((mine) => (keepAdded ? mergeAdded(opened, mine.cards) : opened))
      setLasts(next.lasts)
      lastsAsked.current.clear()
      setOutdated(null)
      if (isMoved) {
        setExtraRounds([])
        setSelectedRound(null)
      }
      if (isApiError(next.routineError)) showToast({ message: next.routineError.message, tone: 'danger' })
    },
    [showToast],
  )

  /** 기록을 열어 화면에 놓는다({@link put}). 여는 사이 다른 날로 옮겼으면 놓지 않는다 */
  const show = useCallback(
    (keepAdded: boolean): Promise<WorkoutSession> => {
      const here = place.current
      const work = (async () => {
        const next = await openRecord()
        if (place.current === here) put(next, keepAdded)
        return next.session
      })()
      opening.current = work
      const done = () => {
        if (opening.current === work) opening.current = null
      }
      work.then(done, done)
      return work
    },
    [openRecord, put],
  )

  /** 루틴을 고친 것이 저장되기 전에 열었다. 저장된 뒤에 연 계획과 달라졌는지 본다. 맞추는 것은 손이 비었을 때다(아래의 이펙트) */
  const watchLateRoutine = useCallback(async () => {
    const [here, record] = [place.current, shown.current]
    const isHere = () => place.current === here && shown.current === record
    if (record?.slot?.kind !== 'plan' || record.session.routineId === null) return
    await routineSaving.settled()
    const routine = isHere() ? await routineApi.get(record.session.routineId).catch(() => null) : null
    if (!routine || routineKeyOf(routine) === record.slot.routineKey) return
    const lasts = await lastsFor(routine, boardRef.current, lastPerformanceOf)
    if (!isHere()) return
    addLasts(lasts)
    setOutdated({ record, slot: record.slot, routine, lasts, place: here })
  }, [addLasts])

  useEffect(() => {
    const here = {}
    place.current = here
    void (async () => {
      // 기록을 열지 못한 채 넣은 종목은 그날 것이다. 들고 가면 옮긴 날의 기록에 저장된다
      if (!shown.current) {
        setCards(() => [])
        setExtraRounds([])
        setSelectedRound(null)
        setLoading(true)
      }
      try {
        // 방금 고치고 나갔다 돌아왔으면 그 저장이 끝난 뒤에 읽는다 — 먼저 읽으면 옛 값이 보인다
        const [routineSaved] = await Promise.all([routineSaving.settled(SAVE_WAIT_MS), saver.edits.idle(SAVE_WAIT_MS)])
        if (place.current !== here) return
        await show(false)
        if (!routineSaved) void watchLateRoutine()
      } catch (err) {
        if (place.current === here && isApiError(err)) showToast({ message: err.message, tone: 'danger' })
      } finally {
        if (place.current === here) setLoading(false)
      }
    })()
    return () => {
      if (place.current === here) place.current = null
    }
  }, [show, watchLateRoutine, setCards, showToast])

  // 카드가 바뀔 때마다 체크하지 않은 행을 임시 저장한다. 기록을 열지 못했으면 자리가 없어 저장하지 않는다
  useEffect(() => {
    if (!draft || (draft.untouched && cards === draft.loaded)) return
    if (saveDraft(draft.slot, cards, parked) || draftFailureTold || cards === draft.loaded) return
    if (!cards.some((card) => card.rows.some((row) => row.savedId === null))) return
    draftFailureTold = true
    showToast({ message: '체크하지 않은 세트를 임시 저장하지 못했어요. 이 화면을 나가면 사라져요', tone: 'danger' })
  }, [cards, parked, draft, showToast])

  // 종목을 펼쳤을 때만 읽는다. 목록 화면에서는 지표를 보여주지 않는다.
  const sessionId = session?.id ?? null
  useEffect(() => {
    if (sessionId === null || openedId === null) return
    let alive = true
    const load = async () => {
      try {
        const result = await statsApi.getSessionIntensity(sessionId)
        if (alive) setIntensity(result)
      } catch {
        // 지표는 보조 정보다. 못 읽어도 기록은 계속할 수 있어야 해서 알리지 않는다
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [sessionId, openedId, statsVersion])

  // 운동 시간은 서버가 세트 저장 시각으로 계산한다. 세트가 바뀌면 그날 기록을 다시 읽는다.
  // 세트 행은 화면이 들고 있으므로 건드리지 않는다 — 체크하지 않은 계획 행이 사라지면 안 된다
  useEffect(() => {
    if (sessionId === null || statsVersion === 0) return
    let alive = true
    workoutApi
      .getSession(sessionId)
      .then((fresh) => {
        // 날짜를 막 옮긴 참이면 alive가 아직 참일 수 있다. 앞 날의 기록이 새 날의 카드 위에 얹히지 않게 같은 기록일 때만 바꾼다
        if (alive) setSession((now) => (now?.id === fresh.id ? fresh : now))
      })
      .catch(() => {
        // 시간은 보조 정보다. 못 읽어도 기록은 계속할 수 있다
      })
    return () => {
      alive = false
    }
  }, [sessionId, statsVersion])

  // 화면을 켜 둔 채 자정을 넘기거나 마지막 세트에서 30분이 지나면 지난 기록이 된다(D-33). 그때 한 번, 그리고 다른 앱에서 돌아올 때
  // 다시 그린다 — 뒤에 있는 동안에는 타이머가 늦는다. 서버에는 묻지 않는다
  const [recheckedAt, recheck] = useReducer(() => Date.now(), 0)
  useEffect(() => {
    const until = session && inProgressUntil(session, new Date())
    const timer = until === null ? undefined : setTimeout(recheck, until - Date.now() + 1)
    const onVisible = () => {
      if (document.visibilityState === 'visible') recheck()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [session, recheckedAt])

  // 고른 RIR이 보이게 잠깐 두었다가 접는다. 다시 고르면 그때부터 다시 센다
  useEffect(() => {
    if (!rirPicked) return
    const { clientSetId } = rirPicked
    const timer = window.setTimeout(() => {
      quietUntil.current = performance.now() + RIR_QUIET_MS
      // 키보드로 골랐으면 초점이 사라지지 않게 그 줄의 RIR로 돌려준다
      if (document.activeElement?.closest('[data-rir-strip]')) document.getElementById(rirTagId(clientSetId))?.focus()
      setRirOpenId((id) => (id === clientSetId ? null : id))
      setRirPicked(null)
    }, RIR_CLOSE_MS)
    return () => window.clearTimeout(timer)
  }, [rirPicked])

  useEffect(() => {
    if (!flashId) return
    const timer = window.setTimeout(() => setFlashId(null), FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [flashId])

  // 회차(결정 기록 D-22). 회차가 둘 이상이면 머리줄 아래에 회차 탭을 달고, 고른 회차의 카드만 보인다 — "+ 종목 추가"도
  // 그 회차에 넣는다. ⋮로 연 빈 회차도 탭이 된다. 회차가 하나뿐이면 탭이 없다(지금까지와 같은 모양).
  // GTG(회차 0, D-23)는 탭이 맨 뒤이고, 있으면 일반 회차 탭도 하나는 둔다 — [1회차][GTG]
  const lastCardRound = Math.max(1, ...cards.filter((card) => card.round !== GTG_ROUND).map((card) => card.round))
  // 종목을 다 빼서 빈 날이 되면 빈 일반 회차는 접는다 — 새로 넣는 종목은 1회차. GTG는 빈 날에도 연다
  const openRounds = extraRounds.filter((round) => round === GTG_ROUND || cards.length > 0)
  const roundSet = new Set([...cards.map((card) => card.round), ...openRounds])
  const hasGtg = roundSet.has(GTG_ROUND)
  if (hasGtg && roundSet.size === 1) roundSet.add(1)
  const roundsShown = [...roundSet].sort((a, b) => roundRank(a) - roundRank(b))
  const showRoundTabs = roundsShown.length > 1
  // 처음 열면 마지막 일반 회차 — GTG는 그날 본 운동이 아니다
  const viewRound =
    selectedRound !== null && roundsShown.includes(selectedRound)
      ? selectedRound
      : (roundsShown.filter((round) => round !== GTG_ROUND).at(-1) ?? 1)
  // 목록에 보이는 카드. 탭이 없으면 전부다
  const visibleCards = showRoundTabs ? cards.filter((card) => card.round === viewRound) : cards

  /**
   * 종목을 카드로 넣는다. 같은 날 다른 회차에서 한 종목이면 그 카드의 값으로, 아니면 직전 기록으로 행을 채운다. 둘 다 없으면
   * 빈 행 하나. 오늘 루틴에서 빠지며 보관한 줄이 있으면 그것이 먼저다({@link addCard})
   */
  const addExercise = (exercise: Exercise, round: number, sameDayRows: SetRow[] | null) => {
    const screen = () => ({ visit: place.current, recordId: shown.current?.session.id ?? null })
    const load = async (): Promise<SetRow[]> => {
      // 들어올 때 기록을 열지 못했으면 지금 다시 연다. 열리면 남아 있던 계획이 돌아오고 고른 종목은 그 뒤에 붙는다
      if (!shown.current) await ensureSession().catch(() => undefined)
      if (sameDayRows && sameDayRows.length > 0) return rowsFromSameDay(sameDayRows)
      const last = await lastPerformanceOf(exercise.id, round === GTG_ROUND)
      if (round !== GTG_ROUND) addLasts(new Map([[exercise.id, last]]))
      return last !== null && last.sets.length > 0 ? rowsFromLast(last.sets) : [emptyRow()]
    }
    void picks.add(screen, load, (rows) =>
      setBoard((prev) =>
        addCard(prev, {
          exerciseId: exercise.id,
          round,
          name: exercise.nameKo,
          measureType: exercise.measureType,
          rows,
          routineTarget: null,
        }),
      ),
    )
  }

  /**
   * 종목을 고르면 시트는 그대로 두고 처음 단계(부위 고르기)로 돌아간다 — 여러 종목을 넣을 때마다
   * 목록으로 나갔다가 "+ 종목 추가"부터 다시 누르지 않게(사용자 요청, 2026-11-18). 다 넣으면 ✕로 닫는다.
   */
  const handlePick = (exercise: Exercise) => {
    setPickerStep({ category: null, group: null })
    // 이 회차에 이미 있는 종목이면 카드를 하나 더 만들지 않고 그 카드를 연다. 전에는 같은 종목 카드가 하나 더 생겼지만
    // 열면 앞 카드가 열려 쓸 수 없었다(2026-11-28)
    const existing = cards.find((card) => card.exerciseId === exercise.id && card.round === viewRound)
    if (existing) {
      closeSheet()
      openCard(existing)
      return
    }
    const round = viewRound
    // 같은 날 앞 카드의 값으로 채운다. GTG와 일반 회차는 서로 채우지 않는다 — GTG는 일부러 가볍게 한다
    const earlier = [...cards]
      .reverse()
      .find((card) => card.exerciseId === exercise.id && (card.round === GTG_ROUND) === (round === GTG_ROUND))
    // 넣었다는 표시는 목록의 "추가됨" 알약 하나다. 화면 아래 알림과 시트 머리줄의 개수는 두지 않는다
    // (사용자 의견 2026-11-18 — 연달아 넣을 때 번거롭고, 알약으로 충분하다)
    addExercise(exercise, round, earlier ? earlier.rows : null)
  }
  // "추가됨"은 지금 넣는 회차의 종목에만 — 다른 회차에 한 종목도 이 회차에 다시 넣을 수 있다
  const addedIds = new Set(cards.filter((card) => card.round === viewRound).map((card) => card.exerciseId))

  /**
   * ⋮ → 회차 추가. 종목이 있는 마지막 회차 다음 회차를 열어 그 탭으로 옮기고, 바로 종목 추가 창을 띄운다. 이미 연 빈 회차가 있으면
   * 그 회차다. 일반 회차에 종목이 하나도 없으면 1회차 그대로 창만 띄운다
   */
  const addRound = () => {
    if (cards.some((card) => card.round !== GTG_ROUND) && lastCardRound < MAX_ROUND) {
      const next = lastCardRound + 1
      setExtraRounds((prev) => [...prev.filter((round) => round === GTG_ROUND), next])
      setSelectedRound(next)
    } else {
      setSelectedRound(lastCardRound)
    }
    setPickerStep({ category: null, group: null })
    setSheet({ kind: 'picker' })
  }

  /** ⋮ → GTG 추가. 그날 GTG 탭을 열고(하루 하나) 바로 종목 추가 창을 띄운다 */
  const addGtg = () => {
    setExtraRounds((prev) => (prev.includes(GTG_ROUND) ? prev : [...prev, GTG_ROUND]))
    setSelectedRound(GTG_ROUND)
    setPickerStep({ category: null, group: null })
    setSheet({ kind: 'picker' })
  }

  /** 그날 기록. 들어올 때 열지 못했으면(신호가 약했으면) 지금 다시 연다 */
  const ensureSession = async (): Promise<WorkoutSession> => {
    // 여는 중이면 그것을 기다린다. 둘이 같이 열면 늦게 온 쪽이 먼저 온 쪽의 카드를 바꾼다
    return session ?? shown.current?.session ?? opening.current ?? show(true)
  }

  /** 사용자가 줄을 고친다. 전과 같은 값이어도 직접 적은 줄이다 */
  const updateRow = (cardIndex: number, rowIndex: number, patch: Partial<SetRow>) => {
    setCards((prev) =>
      prev.map((card, ci) =>
        ci !== cardIndex
          ? card
          : {
              ...card,
              rows: card.rows.map((row, ri) => (ri !== rowIndex ? row : { ...row, ...patch, edited: true })),
            },
      ),
    )
  }

  /**
   * 응답을 기다린 뒤에 고칠 때 쓴다. 기다리는 사이 줄이 지워지거나 더해지면 "몇 번째 줄"은 다른 줄을
   * 가리키므로 {@code clientSetId}로 찾는다. 그 사이 지워진 줄이거나 바꿀 것이 없으면(null) 아무 일도 없다.
   */
  const updateRowById = (clientSetId: string, change: (row: SetRow) => Partial<SetRow> | null) => {
    setCards((prev) => {
      const row = prev.flatMap((card) => card.rows).find((it) => it.clientSetId === clientSetId)
      const patch = row ? change(row) : null
      if (patch === null) return prev
      return prev.map((card) =>
        card.rows.some((it) => it === row)
          ? { ...card, rows: card.rows.map((it) => (it === row ? { ...it, ...patch } : it)) }
          : card,
      )
    })
  }

  /** 저장 실패를 알린다. {@link fail}과 달리 던지지 않는다 — 줄 세운 요청이 끊기지 않게 */
  const notify = (err: unknown) => {
    if (!isApiError(err)) console.error('저장 실패', err)
    showToast({ message: isApiError(err) ? err.message : '저장했는지 확인하지 못했어요', tone: 'danger' })
  }

  /** 세트가 화면과 다르게 됐으면 알린다. 어느 세트인지는 줄에 적혀 있다. {@code value}는 적으려던 RIR이다 */
  const tellRir = (result: RirResult, value?: number | null) => {
    if (result === null) return
    if (result === 'saved') {
      rirSupported()
      return
    }
    // 이전 서버라면 세트마다 같다. 한 번만 알린다
    if (result === 'unsupported' && userId !== null && !isFirstUnsupported(userId)) return
    const message = {
      unsupported: '지금은 RIR을 저장할 수 없어요. 세트는 저장됐어요.',
      replaced: '다른 곳에서 바뀐 세트예요. 저장된 값으로 맞췄어요',
      failed: value === undefined ? 'RIR을 저장하지 못했어요' : rirFailure('failed', value),
      unknown: value === undefined ? 'RIR이 저장됐는지 확인하지 못했어요' : rirFailure('unknown', value),
      unread: '저장된 RIR을 확인하지 못했어요',
    }[result]
    if (result === 'replaced') showToast({ message })
    else showToast({ message: result === 'unsupported' ? message : `${message}. 세트는 그대로예요`, tone: 'danger' })
  }

  /** 세트를 저장하고 고친 결과를 이 화면에 보인다. 부르는 때의 줄은 누를 때의 것이 아니라 지금 것이다 */
  const setView: SetView = {
    current: (clientSetId) =>
      boardRef.current.cards.flatMap((card) => card.rows).find((row) => row.clientSetId === clientSetId) ?? null,
    update: updateRowById,
    statsChanged: bumpStats,
    told: tellRir,
    fail: notify,
  }

  /**
   * 저장된 세트의 값을 서버에 맞춘다. 화면은 이미 바뀌어 있고, 실패하면 서버가 마지막으로 확인해 준 값으로 되돌린다({@link SetSaver}).
   * 같은 세트의 요청은 앞 요청이 끝난 뒤 보낸다. 서버는 세트 한 줄을 통째로 덮어써서, 둘이 겹치면 늦게 끝난 쪽이 앞선 변경을
   * 되돌린다 — 화면은 65kg·8회인데 서버는 65kg·10회로 남는다. +2.5를 빠르게 여러 번 눌러도 마지막 값이 남는다.
   *
   * @param row 고치기 전의 줄
   */
  const sendPatch = (card: SetCard, row: SetRow, change: Partial<SetValues>) => {
    if (session) void saver.edit({ sessionId: session.id, card, row, userId }, change, setView)
  }

  /** 서버에서 세트를 지운다. 남아 있으면 알리고 false */
  const deleteSaved = (sessionId: number, card: SetCard, row: SetRow & { savedId: number }): Promise<boolean> =>
    saver.remove(sessionId, card, row).then(
      () => true,
      (err: unknown) => {
        notify(err)
        return false
      },
    )

  /**
   * 쉬고 나서 할 세트. 이 종목에 체크 안 한 줄이 남았으면 이 종목, 다 했으면 목록에서 다음 종목이고,
   * 뒤에 없으면 앞쪽에 남겨 둔 종목이다. 남은 세트가 없으면 null. 번호는 화면의 숫자(줄 위치)와 같다.
   */
  const nextSet = (cardIndex: number, rowIndex: number): { card: ExerciseCard; setNumber: number } | null => {
    // 방금 체크한 줄은 아직 저장 전 상태라 건너뛴다
    const firstLeft = (card: ExerciseCard, skip: number | null) =>
      card.rows.findIndex((row, index) => index !== skip && row.savedId === null)
    const current = cards[cardIndex]
    const here = firstLeft(current, rowIndex)
    if (here >= 0) return { card: current, setNumber: here + 1 }
    const order = [...cards.keys()].slice(cardIndex + 1).concat([...cards.keys()].slice(0, cardIndex))
    for (const index of order) {
      const at = firstLeft(cards[index], null)
      if (at >= 0) return { card: cards[index], setNumber: at + 1 }
    }
    return null
  }

  // 지금 하는 운동인지, 지난 기록인지. 지난 기록에는 지금 체중을 채우지 않고, 거기 적은 체중도 프로필로 가지 않는다(D-33).
  // 화면을 켜 둔 채 답이 바뀔 수 있어, 저장할 때는 그려 둔 답을 쓰지 않고 그때 다시 본다
  const inProgressNow = (record = session) =>
    record
      ? isInProgress(record, new Date())
      : dateParam
        ? dateParam === serverToday()
        : !sessionIdParam
  const inProgress = inProgressNow()

  /** 카드의 체중 칸 — 보이는 값이 곧 새 세트에 저장될 값이다 */
  const bodyWeightFieldOf = (card: ExerciseCard, live = inProgress) =>
    bodyWeightField(card, newSetBodyWeight(card, cards, live, sendingWeight ?? user?.bodyWeightKg ?? null))

  // 방금 완료한 세트. 여러 종목을 오가도 하나뿐이다
  const justDoneId = session ? justDoneOf(session, cards, lastDone, new Date()) : null

  /** 서버에서 지운 세트들. 저장하지 못한 RIR을 치우고, 방금 완료한 세트였으면 그 표시도 거둔다 */
  const forgetSets = (recordId: number, clientSetIds: string[]) => {
    setLastDone((last) => afterRemoved(last, recordId, justDoneId, clientSetIds))
    if (userId !== null) dropRirs(userId, clientSetIds)
  }

  const toggleSaved = async (cardIndex: number, rowIndex: number) => {
    if (busy) return
    const card = cards[cardIndex]
    const row = card.rows[rowIndex]

    // 이미 저장된 행을 다시 누르면 기록을 취소한다.
    if (row.savedId !== null) {
      if (!session) return
      setBusy(true)
      if (await deleteSaved(session.id, card, { ...row, savedId: row.savedId })) {
        updateRowById(row.clientSetId, uncheckedRow)
        forgetSets(session.id, [row.clientSetId])
        setRirOpenId(null)
        bumpStats()
      }
      setBusy(false)
      return
    }

    // 값이 아직 없는 줄은 체크할 것이 아니라 채울 것이다. 패널을 열어준다.
    // 체크를 푼 어시스트 세트는 보조 무게가 없었어도 그대로 되돌린다 — 다른 앱에서 가져온 횟수만 있는 세트다
    const missing = fieldsOf(card.measureType).filter(
      (field) =>
        row[field] == null && !(row.wasSaved && field === 'weightKg' && card.measureType === 'ASSISTED_BODYWEIGHT'),
    )
    if (missing.length > 0) {
      setExpandedId(row.clientSetId)
      return
    }

    // 체크를 누른 이 순간에 소리를 깨워 둔다. 아이폰은 누르는 순간이 아니면 소리를 켤 수 없는데,
    // 휴식은 저장이 끝난 뒤에 시작한다
    primeSound()
    setBusy(true)
    const order = doneOrder.press()
    // 저장하지 못해도 한 세트다. 채워 둔 값 그대로 체크했어도 직접 적은 줄로 남긴다
    updateRowById(row.clientSetId, () => ({ edited: true }))
    try {
      const target = await ensureSession()
      const bodyWeightKg = usesBodyWeight(card.measureType)
        ? bodyWeightOf(row, bodyWeightFieldOf(card, inProgressNow(target)))
        : null
      const doneSetId = await saver.complete({ sessionId: target.id, card, row, userId }, bodyWeightKg, setView)
      bumpStats()
      setLastDone((last) => afterDone(last, { recordId: target.id, clientSetId: row.clientSetId, order }))
      setFlashId(row.clientSetId)
      setExpandedId(null)
      setRirOpenId(null)
      if (!doneOrder.save(order)) return

      // 본세트를 하나 끝냈으면 쉴 차례다. 워밍업은 쉬지 않고 이어가고, 오늘 할 세트가 더 없으면 쉬지 않는다.
      // GTG는 하루 중 틈틈이 하는 세트라 쉬는 시간을 재지 않는다
      const next =
        row.isWarmup || row.restSec <= 0 || card.round === GTG_ROUND ? null : nextSet(cardIndex, rowIndex)
      if (next) {
        const origin = {
          path: `${location.pathname}?${new URLSearchParams(cardParams(next.card))}`,
          exerciseName: next.card.name,
          setNumber: next.setNumber,
        }
        restTimer.start(row.restSec, origin, doneSetId)
      } else {
        restTimer.dismiss()
        // 앞 세트의 휴식이 아직 돌고 있을 수 있다. 거기에 앞 세트의 RIR을 두면 방금 한 세트로 알고 적는다
        restTimer.unlink()
      }
    } catch (err) {
      notify(err)
    } finally {
      setBusy(false)
    }
  }

  /**
   * 줄의 값을 고친다. 이미 저장된 세트면 서버 값까지 맞춘다 — 여러 값을 같이 고칠 때(일괄 수정, 종류 바꾸기)도
   * 요청은 한 번이다.
   */
  const patchRow = (cardIndex: number, rowIndex: number, wanted: RowChange) => {
    const card = cards[cardIndex]
    const row = card.rows[rowIndex]
    // RIR을 두지 않는 카드(시간 종목·GTG)의 줄에는 실패로 표시해도 RIR 0을 적용하지 않는다
    const change = changeFor(card, wanted)
    updateRow(cardIndex, rowIndex, change)
    sendPatch(card, row, change)
  }

  const patchValues = (cardIndex: number, rowIndex: number, values: Partial<Record<Field, number>>) =>
    patchRow(cardIndex, rowIndex, values)

  /** 세트 종류를 바꾼다(숫자 칸 메뉴) */
  const changeKind = (cardIndex: number, rowIndex: number, kind: SetKind) => {
    const change = kindChange(cards[cardIndex].rows[rowIndex], kind)
    setKindMenuId(null)
    if (change === null) return
    setRirOpenId(null)
    patchRow(cardIndex, rowIndex, change)
  }

  /** 줄 아래에서 고르던 자리만 접는다. 상세는 다른 값도 고치는 자리라 그대로 둔다 */
  const closeRir = ({ clientSetId }: SetRow) => {
    if (rirOpenId === clientSetId) setRirPicked({ clientSetId })
  }

  /** 세트나 그 종목을 서버에서 지우는 중인지. 없어질 세트의 RIR은 고치지 않는다 */
  const isRemoving = (card: ExerciseCard, { clientSetId }: SetRow) =>
    removing.current.has(clientSetId) || (session !== null && removing.current.has(`${session.id}/${cardKey(card)}`))

  /** 빠른 입력이 보이고 있는 세트면 저장하지 못한 것이 거기에 적힌다. 같은 말을 알림으로 또 띄우지 않는다 */
  const viewOf = ({ clientSetId }: SetRow): SetView => ({
    ...setView,
    told: (result, value) => {
      const isInPlace = result === 'failed' || result === 'unknown' || result === 'unread'
      if (!isInPlace || quickShown.current !== clientSetId) tellRir(result, value)
    },
  })

  /**
   * 한 줄의 RIR을 적거나 지운다(null). 통계에 들어가지 않아 다시 읽지 않고, 완료·시각·휴식은 그대로다. 세트 줄 · 상세 · 휴식 중 빠른
   * 입력이 모두 이것을 부른다
   */
  const changeRir = (card: ExerciseCard, row: SetRow, value: number | null) => {
    if (isRemoving(card, row)) return
    closeRir(row)
    void saver.changeRir({ sessionId: session?.id ?? null, card, row, userId }, value, viewOf(row))
  }

  /** 저장하지 못한 RIR을 그만둔다. 서버에 쓰지 않는다({@link SetSaver.giveUpRir}) */
  const giveUpRir = (card: ExerciseCard, row: SetRow) => {
    if (isRemoving(card, row)) return
    closeRir(row)
    if (session) void saver.giveUpRir({ sessionId: session.id, card, row, userId }, viewOf(row))
  }

  /** 실패 세트의 목표. 해낸 횟수보다 커야 해서 그 아래로는 내리지 않는다 */
  const patchTarget = (cardIndex: number, rowIndex: number, value: number) => {
    const row = cards[cardIndex].rows[rowIndex]
    patchRow(cardIndex, rowIndex, { targetReps: Math.max((row.reps ?? 0) + 1, 2, value) })
  }

  /**
   * 카드의 체중 칸(결정 기록 D-26). 그 카드의 줄을 모두 바꾸고 이미 체크한 세트는 서버도 고친다 — 몸무게는 운동 중에 잘 바뀌지
   * 않아 줄마다 적지 않는다. 체중이 빠진 세트가 있으면 빠진 세트에만 넣는다({@link takesTyped}).
   *
   * <p>지금 하는 운동이면 프로필에도 남겨 다음 카드를 채운다. 지난 기록에 적은 것은 그때 체중이라 남기지 않는다(D-33).
   */
  const changeBodyWeight = (cardIndex: number, value: number) => {
    if (value < 20 || value > 300) {
      showToast({ message: '체중은 20~300kg으로 적어 주세요', tone: 'danger' })
      return
    }
    writeBodyWeight(cards[cardIndex], value)
    if (inProgressNow() && value !== (sendingWeight ?? user?.bodyWeightKg)) {
      setSendingWeight(value)
      // 잇달아 적으면 적은 순서대로 보낸다. 겹치면 앞의 값이 나중에 닿아 남을 수 있다
      const applyWeight = ({ userId, bodyWeightKg }: MeResponse) => applyUser({ userId, bodyWeightKg })
      profileLine.current = profileLine.current
        .then(boundToLogin(() => saver.edits.track(authApi.updateMe({ bodyWeightKg: value }))))
        .then(applyWeight)
        .catch(async (err: unknown) => {
          notify(err)
          if (isUnsure(err)) await authApi.getMe().then(applyWeight).catch(() => undefined)
        })
        .then(() => setSendingWeight((sending) => (sending === value ? null : sending)))
    }
  }

  /** 칸에 보이는 체중을 그대로 넣는다. 그 숫자를 다시 적는 것과 같은 세트에 들어가고, 프로필은 그대로다 */
  const fillBodyWeight = (cardIndex: number) => {
    const { value } = bodyWeightFieldOf(cards[cardIndex])
    if (value != null) writeBodyWeight(cards[cardIndex], value)
  }

  const writeBodyWeight = (card: ExerciseCard, value: number) => {
    const field = bodyWeightFieldOf(card)
    for (const row of card.rows.filter((row) => takesTyped(row, field))) {
      updateRowById(row.clientSetId, () => ({ bodyWeightKg: value, edited: true }))
      if (row.bodyWeightKg !== value) sendPatch(card, row, { bodyWeightKg: value })
    }
  }

  /** 실패 세트의 해낸 횟수는 목표보다 적게 — 목표에 닿으면 실패가 아니다 */
  const clampField = (row: SetRow, field: Field, value: number) =>
    field === 'reps' && row.targetReps != null ? Math.min(value, row.targetReps - 1) : value

  const patchValue = (cardIndex: number, rowIndex: number, field: Field, value: number) =>
    patchValues(cardIndex, rowIndex, { [field]: value })

  const addRow = (cardIndex: number) => {
    setCards((prev) =>
      prev.map((card, ci) => (ci === cardIndex ? { ...card, rows: [...card.rows, addedRow(card.rows.at(-1))] } : card)),
    )
  }

  const removeRow = async (cardIndex: number, rowIndex: number) => {
    const card = cards[cardIndex]
    const row = card.rows[rowIndex]
    if (removing.current.has(row.clientSetId)) return
    if (row.savedId !== null && session) {
      removing.current.add(row.clientSetId)
      const removed = await deleteSaved(session.id, card, { ...row, savedId: row.savedId })
      removing.current.delete(row.clientSetId)
      if (!removed) return
      forgetSets(session.id, [row.clientSetId])
      bumpStats()
    }
    // 지우는 동안 다른 줄이 먼저 사라졌을 수 있다. 줄 번호가 아니라 그 줄을 찾아 지운다
    setCards((prev) =>
      prev.map((card) =>
        card.rows.some((it) => it.clientSetId === row.clientSetId)
          ? { ...card, rows: card.rows.filter((it) => it.clientSetId !== row.clientSetId) }
          : card,
      ),
    )
  }

  /**
   * 세트 지우기. 체크한 세트는 되돌릴 수 없는 삭제라 한 번 묻고, 아직 체크하지 않은 줄은 바로 지운다(사용자 요청, 2026-11-28).
   */
  const askRemoveRow = (cardIndex: number, rowIndex: number) => {
    const row = cards[cardIndex].rows[rowIndex]
    if (row.savedId !== null) setSheet({ kind: 'removeSet', clientSetId: row.clientSetId })
    else void removeRow(cardIndex, rowIndex)
  }

  /** 확인 창에서 지우기 — 묻는 사이 줄이 옮겨졌을 수 있어 줄 번호가 아니라 그 줄을 찾는다 */
  const confirmRemoveRow = (clientSetId: string) => {
    const cardIndex = cards.findIndex((card) => card.rows.some((row) => row.clientSetId === clientSetId))
    closeSheet()
    if (cardIndex < 0) return
    void removeRow(cardIndex, cards[cardIndex].rows.findIndex((row) => row.clientSetId === clientSetId))
  }

  /**
   * 종목 빼기. 체크한 세트가 없으면 바로 빼고, 있으면 되돌릴 수 없는 삭제라 한 번 묻는다 —
   * 카드를 여는 자리 바로 옆이라 잘못 누르기 쉽다.
   */
  const askRemoveCard = (card: ExerciseCard) => {
    if (session && card.rows.some((row) => row.savedId !== null)) {
      setSheet({ kind: 'removeCard', recordId: session.id, card: cardKey(card) })
      return
    }
    setBoard((prev) => dropCard(prev, cardKey(card)))
  }

  /**
   * 끌어서 순서를 바꿨을 때(「운동기록_방식_설계서」 3.2). 화면은 바로 바꾸고 서버에 순서를 남긴다 — 지난 기록도
   * 이 순서로 보이게(브라우저 임시 저장은 다음 날까지다). 세트 없는 계획 종목의 자리도 같이 보낸다
   */
  const moveCard = (from: number, to: number) => {
    // 끌기는 보이는 카드(고른 회차) 안의 자리다. 한 회차의 카드는 붙어 있어서 전체 목록의 자리로 바꿔 그대로 옮긴다
    const fromIndex = cards.indexOf(visibleCards[from])
    const toIndex = cards.indexOf(visibleCards[to])
    if (fromIndex < 0 || toIndex < 0) return
    const next = [...cards]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    setCards(() => next)
    if (session) {
      workoutApi
        .updateSession(session.id, { cardOrder: next.map((card) => ({ exerciseId: card.exerciseId, round: card.round })) })
        .catch(fail)
    }
  }
  // 나눠 받는다 — 상자 ref와 같은 객체에서 읽으면 React 컴파일러 검사가 객체 전체를 ref로 본다
  const {
    containerRef: listRef,
    rowHandlers: reorderHandlers,
    styleOf: reorderStyle,
    liftedIndex,
  } = useDragReorder({
    // 고른 회차 안에서만 옮긴다 — 다른 회차로 옮기려면 세트의 회차를 바꿔야 한다
    count: visibleCards.length,
    onReorder: moveCard,
    // 들어 올린 뒤에는 옆으로 밀기(날짜 넘기기)로 보지 않는다
    onLift: () => {
      swipeStart.current = null
    },
  })

  /** 확인 창에서 빼기. 창이 가리키던 그 기록의 그 종목·회차만 지운다 */
  const removeCard = async (recordId: number, { exerciseId, round, rows }: ExerciseCard) => {
    const key = cardKey({ exerciseId, round })
    const sending = `${recordId}/${key}`
    if (removing.current.has(sending)) return
    removing.current.add(sending)
    // 세트를 하나씩 지우면 중간에 끊겼을 때 일부만 남는다.
    const removed = await saver.edits.track(workoutApi.deleteExercise(recordId, exerciseId, round)).then(
      () => true,
      async (err: unknown) => {
        // 지워졌는데 답만 잃었거나, 다른 기기에서 먼저 지웠을 수 있다(404). 서버에 남은 세트가 없으면 지운 것이다
        if (isUnsure(err) || (isApiError(err) && err.status === 404)) {
          const record = await workoutApi.getSession(recordId).catch(() => null)
          if (record && !savedCards(record).some((it) => cardKey(it) === key)) return true
        }
        notify(err)
        return false
      },
    )
    removing.current.delete(sending)
    if (!removed) return
    forgetSets(recordId, rows.map((row) => row.clientSetId))
    bumpStats()
    setSheet((now) => (now?.kind === 'removeCard' && now.recordId === recordId && now.card === key ? null : now))
    // 지우는 동안 다른 날로 옮겼을 수 있다
    if (shown.current?.session.id === recordId) setBoard((prev) => dropCard(prev, key))
  }

  /**
   * 다른 날짜의 기록으로 옮긴다. 날짜만 바꾸면 화면이 그날 기록을 연다 — 기록이 없던 날이면
   * 그 날짜의 빈 기록이 열려 빠뜨린 운동을 채울 수 있다. ‹ ›와 목록을 옆으로 밀기가 같이 쓴다.
   */
  const goToDay = (delta: number) => {
    const target = shiftDate(dayKey, delta)
    if (target > serverToday()) {
      showToast({ message: '아직 오지 않은 날은 기록할 수 없어요', tone: 'danger' })
      return
    }
    setDaySlide({ day: target, direction: delta > 0 ? 'next' : 'prev' })
    navigate(`${paths.session}?date=${target}`, { replace: true })
  }

  const savedCount = cards.reduce(
    (sum, card) => sum + card.rows.filter((row) => row.savedId !== null).length,
    0,
  )

  const openedIndex = cards.findIndex((card) => String(card.exerciseId) === openedId && card.round === openedRound)
  const opened = openedIndex >= 0 ? cards[openedIndex] : null

  // 가리키던 것이 화면에서 없어진 창은 버린다 — 다른 날로 옮겼거나, 펼친 종목에서 나왔거나. 들고 있으면 나중에 되살아난다
  const sheetView = { recordId: session?.id ?? null, cards, opened }
  const sheet = askedSheet && isAnswerable(askedSheet, sheetView) ? askedSheet : null
  if (askedSheet !== sheet) setSheet(sheet)
  const removingCard = sheet?.kind === 'removeCard' ? cardToRemove(sheet, sheetView) : null

  // 쉬는 동안 RIR을 적을 세트. 그 휴식을 부른 세트이고, 카드에서 찾은 줄을 그대로 쓰므로 세트 줄·상세와 값이 늘 같다. 화면이 낮으면
  // 고치는 칸을 덮지 않게 시간만 둔다
  const quick = !loading && rirSettings.rirQuickInput && hasRoom ? quickSetOf(cards, restTimer.doneSetId) : null
  const quickId = quick?.row.clientSetId ?? null
  useEffect(() => {
    quickShown.current = quickId
    return () => {
      quickShown.current = null
    }
  }, [quickId])
  // 직전 RIR 참고를 켰을 때만. 지금 보이는 종목의 직전 기록을 아직 읽지 않았으면 — 오늘 한 세트가 있어 채울 것이 없던 종목이다 — 한 번
  // 읽는다. 읽지 못하면 보이지 않을 뿐이고, 기록을 다시 열 때 다시 읽는다
  const usesLast = rirSettings.rirLastReference && session !== null
  const unreadLast = [opened, quick?.card].find((card) => card && acceptsRir(card) && !lasts.has(card.exerciseId))?.exerciseId
  useEffect(() => {
    const recordId = shown.current?.session.id
    if (!usesLast || unreadLast === undefined || lastsAsked.current.has(unreadLast)) return
    lastsAsked.current.add(unreadLast)
    void lastPerformanceOf(unreadLast)
      .catch((err: unknown) => {
        console.error('직전 기록을 읽지 못했다', err)
        return null
      })
      .then((last) => {
        if (shown.current?.session.id === recordId) addLasts(new Map([[unreadLast, last]]))
      })
  }, [usesLast, unreadLast, addLasts])
  /** 직전 운동의 같은 순서 세트에 적은 RIR. 끄거나 없으면 null */
  const previousOf = (card: ExerciseCard, row: SetRow) =>
    usesLast ? previousRirOf(lasts.get(card.exerciseId), session, card, row) : null

  const restBar = (
    <RestBar ref={dock}>
      {quick && (
        <QuickRirInput
          key={quick.row.savedId}
          quick={quick}
          previous={previousOf(quick.card, quick.row)}
          isElsewhere={quick.card !== opened}
          hasRounds={showRoundTabs}
          isLocked={busy}
          onChange={(value) => changeRir(quick.card, quick.row, value)}
          onGiveUp={() => giveUpRir(quick.card, quick.row)}
        />
      )}
    </RestBar>
  )

  /**
   * 늦게 저장된 루틴에 맞춘다(결정 기록 D-41 · D-42). 다시 열 때와 같은 규칙({@link fitRoutine})이라 적어 둔 값이 남는다. 창을 열었거나 종목을
   * 펼쳤거나 끄는 중이거나 보낸 세트의 답을 기다리는 중이면 미뤘다가, 손이 비면 맞춘다 — 하던 일이 가리키는 카드가 그 사이 바뀌지 않게
   */
  const handsFree = sheet === null && opened === null && liftedIndex < 0
  const fittedTo = useRef<Outdated | null>(null)
  useEffect(() => {
    if (!outdated || !handsFree || place.current !== outdated.place) return
    let alive = true
    // 답이 오면 그 카드가 바뀐다. 그러면 여기는 그만두고 다시 돈다
    void saver.edits.idle().then(() => {
      // 맞춘 것을 그리기 전에 여기가 한 번 더 돌 수 있다. 바뀐 만큼 더하는 규칙이라 두 번 맞추면 줄이 더 붙는다
      if (!alive || fittedTo.current === outdated) return
      fittedTo.current = outdated
      const { record, routine, lasts } = outdated
      const slot = { ...outdated.slot, routineKey: routineKeyOf(routine) }
      // 연 뒤에 고친 카드는 루틴에서 빠졌어도 화면에 둔다. 빠진 것을 모르고 적던 것이다
      const isKept = (card: ExerciseCard) => !record.cards.includes(card)
      const fit = (mine: Board) => fitRoutine(mine, routine, outdated.slot.routineKey, lasts, { isKept })
      const fitted = fit(board)
      shown.current = { ...record, ...fitted, slot }
      // 깨진 임시 저장은 이것으로도 덮지 않는다. 손댄 것이 아니다
      setDraft((now) => now && { slot, loaded: fitted.cards, untouched: now.untouched && now.loaded === board.cards })
      // 고른 종목이 방금 들어와 아직 그리지 않았을 수 있다. 그것도 살린다
      setBoard((mine) => (mine === board ? fitted : fit(mine)))
      setOutdated(null)
      showToast({ message: '바꾼 루틴이 늦게 저장됐어요. 지금 맞췄어요' })
    })
    return () => {
      alive = false
    }
  }, [outdated, board, handsFree, showToast])

  // 기록 화면에 있는 동안 브라우저의 "가로로 밀어 뒤로·앞으로 가기"를 끈다. 이 화면의 가로 밀기는
  // 목록에서는 이전·다음 날, 종목 화면에서는 이전·다음 종목이다 — 끄지 않으면 터치 화면의 크롬 등은 같은
  // 손짓으로 화면을 나가 버린다. 이 동작은 문서 맨 위(html)의 overscroll-behavior로만 끌 수 있어
  // (touch-action으로는 안 된다) 여기서 켜고 끈다
  useEffect(() => {
    const root = document.documentElement
    const before = root.style.overscrollBehaviorX
    root.style.overscrollBehaviorX = 'none'
    return () => {
      root.style.overscrollBehaviorX = before
    }
  }, [])

  /**
   * 종목 열기·닫기와 방문 기록.
   *
   * <p>목록에서 종목을 열 때만 기록을 하나 쌓는다 — 휴대폰·브라우저의 뒤로가기가 목록으로
   * 돌아오게. 화면의 ←는 그 기록을 되돌리고, 종목 사이를 ‹ ›로 넘길 때는 바꿔 끼운다.
   * ←가 목록을 새로 쌓으면 목록의 ←(한 칸 뒤로)가 다시 종목으로 가서, 둘이 끝없이 돈다.
   */
  const listParams: Record<string, string> = dateParam ? { date: dateParam } : routineDay ? { routineDay } : {}
  const cardParams = (card: { exerciseId: number; round: number }): Record<string, string> => ({
    ...listParams,
    exercise: String(card.exerciseId),
    ...(card.round !== 1 ? { round: String(card.round) } : {}),
  })
  const openedFromList = (location.state as { fromList?: boolean } | null)?.fromList === true
  const backToList = () => {
    // 목록은 보던 카드의 회차 탭으로 돌아온다 — 주소로 바로 카드를 열었을 때도
    if (opened) setSelectedRound(opened.round)
    if (openedFromList) navigate(-1)
    // 새로고침·주소로 바로 들어와 쌓아 둔 목록이 없으면 지금 자리를 목록으로 바꾼다
    else setParams(listParams, { replace: true })
  }
  const openCard = (card: ExerciseCard) => {
    setSlide(null)
    setParams(cardParams(card), { state: { fromList: true } })
  }
  const switchCard = (card: ExerciseCard, direction: 'next' | 'prev') => {
    setSlide(direction)
    setParams(cardParams(card), { replace: true, state: location.state })
  }

  /**
   * 밀기 시작. 입력칸·시트·휴식 띠에서 시작했거나, 화면 끝(브라우저·휴대폰의 뒤로 밀기 자리)이거나,
   * 키보드가 떠 있으면(숫자를 치는 중) 넘기지 않는다 — 치던 값이 종목과 함께 사라진다.
   */
  const onSwipeStart = (e: ReactTouchEvent) => {
    swipeStart.current = null
    if (e.touches.length !== 1) return
    const touch = e.touches[0]
    const target = e.target as Element
    if (touch.clientX < SWIPE_EDGE_PX || touch.clientX > window.innerWidth - SWIPE_EDGE_PX) return
    if (target.closest('input, textarea, select, [role="dialog"], [data-no-swipe]')) return
    if (document.activeElement instanceof HTMLInputElement) return
    swipeStart.current = { x: touch.clientX, y: touch.clientY, at: e.timeStamp }
  }
  /** 밀기 끝. 오른쪽에서 왼쪽으로 밀면 다음(종목·날), 왼쪽에서 오른쪽이면 이전 */
  const swipeDirection = (e: ReactTouchEvent): 'next' | 'prev' | null => {
    const start = swipeStart.current
    swipeStart.current = null
    if (!start || e.changedTouches.length === 0) return null
    const touch = e.changedTouches[0]
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * SWIPE_RATIO) return null
    if (e.timeStamp - start.at > SWIPE_MAX_MS) return null
    return dx < 0 ? 'next' : 'prev'
  }

  const dayKey = session?.performedOn ?? dateParam ?? serverToday()
  // 머리말 아래 한 줄. 시간은 사후 입력만 있는 날이면 없다
  const duration = session?.effectiveDurationSec ?? null
  const daySummary =
    savedCount === 0
      ? '완료 체크한 세트만 저장돼요'
      : duration !== null
        ? `${savedCount}세트 · ${formatDuration(duration)}`
        : `${savedCount}세트`
  if (loading) {
    return (
      <div className={styles.page}>
        <div className={styles.header}>
          <div className={styles.headerSpacer} />
          <div className={styles.headerNav}>
            <span className={styles.headerTitle}>운동 기록</span>
          </div>
          <div className={styles.headerSpacer} />
        </div>
        <div className={styles.loading}>불러오는 중…</div>
      </div>
    )
  }

  // ── 2단계: 종목 하나의 세트
  if (opened) {
    const fields = fieldsOf(opened.measureType)
    const primaryField = fields[0]
    const hasReps = fields.includes('reps') && fields.length > 1
    // 맨몸·중량 맨몸·어시스트는 체중으로 실제로 든 무게를 낸다(결정 기록 D-26)
    const bodyWeight = bodyWeightFieldOf(opened)
    const isAssisted = opened.measureType === 'ASSISTED_BODYWEIGHT'
    /** 줄 아래 부하. 저장된 세트는 그 세트에 적힌 체중으로만(D-33), 아직 체크하지 않은 줄은 저장될 체중으로 */
    const rowLoad = (row: SetRow): number | null =>
      loadOf(opened.measureType, row.weightKg, bodyWeightOf(row, bodyWeight))
    const showStats =
      opened.measureType === 'WEIGHT_REPS' ||
      opened.measureType === 'WEIGHTED_BODYWEIGHT' ||
      (usesBodyWeight(opened.measureType) && (bodyWeight.value != null || bodyWeight.mixed))
    /** 무게 칸 이름 — 어시스트 머신은 보조 무게다 */
    const labelOf = (field: Field) => (field === 'weightKg' && isAssisted ? '보조' : FIELD_LABEL[field])
    const step = primaryField === 'weightKg' ? STEP_WEIGHT : 1
    // ‹ ›와 옆으로 밀기는 같은 회차 안의 카드로만 넘긴다 — 목록의 회차 탭 하나가 한 장이다
    const roundCards = cards.filter((card) => card.round === opened.round)
    const roundPos = roundCards.indexOf(opened)
    const prevCard = roundPos > 0 ? roundCards[roundPos - 1] : null
    const nextCard = roundPos < roundCards.length - 1 ? roundCards[roundPos + 1] : null

    const savedRows = opened.rows.filter((row) => row.savedId !== null)
    const { max: savedMax, volume: savedVolume, addedOnly } = cardStats(opened)
    // 중량 딥스 같은 종목은 체중을 모르면 매단 무게만 안다(+로 적는다). 1RM은 중량 종목만 낸다
    const isAddedWeight =
      addedOnly || (opened.measureType === 'WEIGHTED_BODYWEIGHT' && savedRows.length === 0 && bodyWeight.value == null)
    const withBodyWeight = usesBodyWeight(opened.measureType) && !isAddedWeight
    // 다른 세션의 응답이 남아 있을 수 있어 세션 번호까지 맞춰 본다. 1RM은 그날 그 종목 기준이라, 아직 체크한 세트가 없는
    // 카드(같은 종목의 다음 회차 등)에는 띄우지 않는다 — 최대 무게·볼륨은 비어 있는데 1RM만 있으면 어긋나 보인다
    const isGtgCard = opened.round === GTG_ROUND
    // GTG 카드에도 띄우지 않는다 — 서버가 GTG를 1RM에서 빼서, 같은 종목의 본 운동 1RM이 뜬다
    const openedOneRm =
      savedRows.length > 0 && !isGtgCard && intensity && intensity.sessionId === session?.id
        ? (intensity.exercises.find((e) => e.exerciseId === opened.exerciseId)?.estimatedOneRm ?? null)
        : null

    // 세트 번호는 줄 위치 그대로다. 워밍업·실패는 숫자 색으로 가른다(사용자 결정, 결정 기록 D-15)
    const badges = opened.rows.map((_, index) => String(index + 1))
    // 시간 종목은 횟수가 없어 실패 세트가 없다
    const kindChoices: SetKind[] = fields.includes('reps') ? ['MAIN', 'WARMUP', 'FAIL'] : ['MAIN', 'WARMUP']

    // 넘긴 쪽에서 새 종목이 밀려 들어온다. key가 바뀌어야 애니메이션이 다시 돈다
    const slideClass = slide === 'next' ? styles.slideNext : slide === 'prev' ? styles.slidePrev : ''

    return (
      <>
        <div
          className={`${styles.page} ${styles.swipeArea}`}
          onTouchStart={onSwipeStart}
          onTouchEnd={(e) => {
            const direction = swipeDirection(e)
            if (direction === 'next' && nextCard) switchCard(nextCard, 'next')
            if (direction === 'prev' && prevCard) switchCard(prevCard, 'prev')
          }}
          onTouchCancel={() => {
            swipeStart.current = null
          }}
        >
          <div className={styles.header}>
            <button
              type="button"
              className={styles.headerBack}
              onClick={backToList}
              aria-label="종목 목록으로"
            >
              ←
            </button>
            <div className={styles.headerNav}>
              <button
                type="button"
                className={styles.navArrow}
                disabled={!prevCard}
                onClick={() => prevCard && switchCard(prevCard, 'prev')}
                aria-label="이전 종목"
              >
                ‹
              </button>
              {/* 같은 종목을 두 회차에 하면 이름이 같다 — 몇 회차 카드인지 이름 아래에 */}
              {showRoundTabs ? (
                <div className={styles.dayCenter}>
                  <span className={styles.dayTitle}>{opened.name}</span>
                  <span className={styles.daySub}>{roundLabel(opened.round)}</span>
                </div>
              ) : (
                <span className={styles.headerTitle}>{opened.name}</span>
              )}
              <button
                type="button"
                className={styles.navArrow}
                disabled={!nextCard}
                onClick={() => nextCard && switchCard(nextCard, 'next')}
                aria-label="다음 종목"
              >
                ›
              </button>
            </div>
            <button
              type="button"
              className={styles.headerBack}
              onClick={() =>
                navigate(paths.exerciseDetail(opened.exerciseId), {
                  state: { fromSession: `${location.pathname}${location.search}` },
                })
              }
              aria-label="종목 정보"
            >
              ⓘ
            </button>
          </div>

          {/*
            지표 3종. 저장된 세트만 센다 — 아직 체크하지 않은 줄은 한 것이 아니다.
            볼륨은 본세트의 무게×횟수 합이다. 종목 하나 안이라 무게를 그대로 더해도 비교가 된다.
          */}
          {showStats && (
            <div key={`stats-${opened.exerciseId}`} className={`${styles.stats} ${slideClass}`}>
              {[
                {
                  label: '최대 무게',
                  value: savedMax.value == null ? '—' : `${isAddedWeight ? '+' : ''}${trimNumber(savedMax.value)}`,
                  unit: savedMax.value == null ? '' : 'kg',
                  note: savedMax.missing
                    ? MISSING_LABEL[savedMax.missing]
                    : withBodyWeight
                      ? '체중 포함'
                      : isAddedWeight
                        ? '추가 중량 기준'
                        : '이번 기록',
                },
                {
                  label: '최대 1RM',
                  value: openedOneRm == null ? '—' : String(openedOneRm),
                  unit: openedOneRm == null ? '' : 'kg',
                  note: opened.measureType === 'WEIGHT_REPS' ? '12회 이하 세트 기준' : '중량 종목만 추정',
                },
                {
                  label: '볼륨',
                  value:
                    savedVolume.value == null
                      ? '—'
                      : `${isAddedWeight ? '+' : ''}${savedVolume.value.toLocaleString('ko-KR')}`,
                  unit: savedVolume.value == null ? '' : 'kg',
                  note: savedVolume.missing ? MISSING_LABEL[savedVolume.missing] : '워밍업 제외',
                },
              ].map((stat) => (
                <div key={stat.label} className={styles.stat}>
                  <div className={styles.statLabel}>{stat.label}</div>
                  <div className={styles.statValueRow}>
                    <span className={styles.statValue}>{stat.value}</span>
                    <span className={styles.statUnit}>{stat.unit}</span>
                  </div>
                  <div className={styles.statNote}>{stat.note}</div>
                </div>
              ))}
            </div>
          )}

          {opened.routineTarget && (
            <div key={`routine-${opened.exerciseId}`} className={`${styles.routineBar} ${slideClass}`}>
              {dayKey === serverToday() ? '오늘' : formatDayLabel(dayKey)} 루틴 · {opened.routineTarget}
            </div>
          )}

          <div
            key={`sets-${opened.exerciseId}`}
            data-above-dock
            className={`${styles.setScroll} ${slideClass}`}
          >
            {usesBodyWeight(opened.measureType) && (
              <div className={styles.bodyWeightRow}>
                <div className={styles.bodyWeightLine}>
                  <span className={styles.fieldLabel}>체중</span>
                  <NumberField
                    className={styles.fieldValue}
                    value={bodyWeight.value}
                    allowDecimal
                    commitSame={bodyWeight.missing > 0}
                    onCommit={(value) => changeBodyWeight(openedIndex, value)}
                    aria-label="체중"
                  />
                  <span className={styles.fieldUnit}>kg</span>
                  <span className={styles.bodyWeightHint}>
                    {bodyWeightHint(bodyWeight, inProgress).map((line) => (
                      <span key={line}>{line}</span>
                    ))}
                  </span>
                  {bodyWeight.missing > 0 && bodyWeight.value != null && (
                    <button
                      type="button"
                      className={styles.fillButton}
                      onClick={() => fillBodyWeight(openedIndex)}
                      aria-label={`체중이 없는 ${bodyWeight.missing}세트에 ${trimNumber(bodyWeight.value)}kg 채우기`}
                    >
                      채우기
                    </button>
                  )}
                </div>
                {opened.rows.some((row) => !takesTyped(row, bodyWeight)) && (
                  <span className={styles.bodyWeightNote}>빈 세트에만 들어가요. 이미 적힌 체중은 그대로예요</span>
                )}
              </div>
            )}
            <div
              className={styles.setList}
              // RIR을 고른 자리가 막 접혔다. 그 자리로 올라온 줄이 잇단 탭을 받지 않게 한다
              onClickCapture={(e) => {
                if (performance.now() < quietUntil.current) e.stopPropagation()
              }}
            >
              {opened.rows.map((row, rowIndex) => {
                const done = row.savedId !== null
                const expanded = expandedId === row.clientSetId
                const kind = kindOf(row)
                // 체중 칸 하나로 말할 수 없을 때만 줄마다 적는다 — 세트마다 다르거나, 칸에 값이 있는데 빠진 세트가 있을 때
                const showWeight =
                  usesBodyWeight(opened.measureType) &&
                  (bodyWeight.mixed || (bodyWeight.missing > 0 && bodyWeight.value != null))
                const rowWeight = showWeight ? bodyWeightOf(row, bodyWeight) : null
                const canRir = canWriteRir(opened, row)
                const autoZero = isAutoZero(opened, row)
                const rirOpen = canRir && rirOpenId === row.clientSetId && !expanded
                // 적은 값은 늘 보이고, 적지 않은 세트는 방금 완료한 하나에만 버튼을 둔다. 나머지는 ⌄에서 적는다
                const showsRir =
                  autoZero ||
                  (canRir &&
                    (row.manualRir !== null || row.unsavedRir !== undefined || rirOpen || (done && row.clientSetId === justDoneId && !expanded)))
                const rirPicker = (
                  <RirPicker
                    value={row.manualRir}
                    unsaved={row.unsavedRir}
                    previous={previousOf(opened, row)}
                    isInPanel={expanded}
                    onChange={(value) => changeRir(opened, row, value)}
                    onGiveUp={() => giveUpRir(opened, row)}
                  />
                )
                return (
                  <div
                    key={row.clientSetId}
                    className={`${styles.setWrap} ${
                      flashId === row.clientSetId ? styles.setWrapFlash : ''
                    }`}
                  >
                    {/*
                      줄 전체가 완료 체크다 — 운동 중에는 작은 체크박스를 정확히
                      누르기 어렵다. ✕·⌄는 그 안에서 다른 일을 하므로 클릭이
                      위로 올라가지 않게 막는다.
                    */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => void toggleSaved(openedIndex, rowIndex)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          void toggleSaved(openedIndex, rowIndex)
                        }
                      }}
                      aria-label={
                        done ? `${badges[rowIndex]}세트 기록 취소` : `${badges[rowIndex]}세트 완료`
                      }
                    >
                      <div className={styles.setRow}>
                        <span
                          className={[
                            styles.check,
                            done ? (row.isWarmup ? styles.checkOnWarmup : styles.checkOn) : '',
                          ].join(' ')}
                          aria-hidden="true"
                        >
                          {done && (
                            <svg width="15" height="11" viewBox="0 0 16 12">
                              <path
                                d="M1 6l4.5 4.5L15 1"
                                stroke={row.isWarmup ? 'var(--warn)' : 'var(--on-fill)'}
                                strokeWidth="2.5"
                                fill="none"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                        </span>

                        {/* 숫자 칸을 누르면 세트 종류 메뉴. 줄을 누르는 것(완료 체크)과 다른 일이라 위로 올리지 않는다 */}
                        <span
                          className={styles.kindWrap}
                          role="presentation"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className={[styles.numPill, done ? styles.numPillDone : '', KIND_COLOR[kind]].join(' ')}
                            aria-haspopup="menu"
                            aria-expanded={kindMenuId === row.clientSetId}
                            aria-label={`${badges[rowIndex]}세트, ${KIND_LABEL[kind]} — 종류 바꾸기`}
                            onClick={() => setKindMenuId(kindMenuId === row.clientSetId ? null : row.clientSetId)}
                          >
                            {badges[rowIndex]}
                          </button>
                          {kindMenuId === row.clientSetId && (
                            <>
                              <button
                                type="button"
                                className={styles.kindBackdrop}
                                aria-label="세트 종류 닫기"
                                onClick={() => setKindMenuId(null)}
                              />
                              <div className={styles.kindMenu} role="menu">
                                {kindChoices.map((choice) => (
                                  <button
                                    key={choice}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={kind === choice}
                                    className={`${styles.kindItem} ${kind === choice ? styles.kindItemOn : ''}`}
                                    onClick={() => changeKind(openedIndex, rowIndex, choice)}
                                  >
                                    <span className={`${styles.kindMark} ${KIND_COLOR[choice]}`} aria-hidden="true">
                                      {badges[rowIndex]}
                                    </span>
                                    {KIND_LABEL[choice]}
                                  </button>
                                ))}
                              </div>
                            </>
                          )}
                        </span>

                        <span className={styles.values}>
                          {fields.map((field, fieldIndex) => (
                            <span key={field} className={fieldIndex === 0 ? styles.colA : styles.colB}>
                              <span
                                className={[
                                  styles.bigVal,
                                  done ? styles.bigValDone : '',
                                  row[field] == null ? styles.bigValEmpty : '',
                                  field === 'reps' && kind === 'FAIL' ? styles.failVal : '',
                                ].join(' ')}
                              >
                                {row[field] == null ? (
                                  '–'
                                ) : field === 'reps' && kind === 'FAIL' ? (
                                  <>
                                    {row.reps}
                                    <span className={styles.failOf}>/{row.targetReps}</span>
                                  </>
                                ) : (
                                  `${
                                      field !== 'weightKg'
                                        ? ''
                                        : opened.measureType === 'WEIGHTED_BODYWEIGHT'
                                          ? '+'
                                          : isAssisted
                                            ? '−'
                                            : ''
                                    }${trimNumber(row[field] as number)}`
                                )}
                              </span>
                              <span className={styles.unit}>{FIELD_UNIT[field]}</span>
                            </span>
                          ))}
                        </span>

                        {/*
                          세트 삭제 ✕는 횟수 바로 오른쪽 — 펼치기(⌄)와 떨어뜨린다. 바로 옆에 있을 때 펼치려다 지우는 일이 있었다
                          (사용자 의견, 2026-11-28). 줄을 누르는 것(완료 체크)과 다른 일이라 위로 올리지 않는다. 체크한 세트는 한 번 묻는다
                        */}
                        <span
                          className={styles.removeWrap}
                          role="presentation"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className={styles.iconBtn}
                            onClick={() => askRemoveRow(openedIndex, rowIndex)}
                            aria-label="세트 삭제"
                          >
                            ✕
                          </button>
                        </span>

                        <span
                          className={styles.rowActions}
                          role="presentation"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className={`${styles.chevron} ${expanded ? styles.chevronOpen : ''}`}
                            onClick={() => {
                              setRirOpenId(null)
                              setExpandedId(expanded ? null : row.clientSetId)
                            }}
                            aria-label={expanded ? '값 접기' : '값 고치기'}
                          >
                            <svg width="17" height="10" viewBox="0 0 18 11">
                              <path
                                d="M1.5 1.5L9 9l7.5-7.5"
                                stroke="currentColor"
                                strokeWidth="2"
                                fill="none"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </button>
                        </span>
                      </div>

                      <div className={styles.subLine}>
                        <span className={showsRir && fields.length > 1 ? rirStyles.infoLead : rirStyles.info}>
                          {/* GTG는 쉬는 시간을 재지 않아 적지 않는다 */}
                          {!isGtgCard && <span>휴식 {formatRest(row.restSec)}</span>}
                          {row.isWarmup && <span className={styles.subWarmup}>워밍업 · 분석 제외</span>}
                          {/* 어시스트는 몸무게 − 보조 무게가 받은 부하다. 문구는 사용자가 의견을 묻는 중("실제"·"든 무게"·계산식을 거쳐 2026-12-02 "부하") */}
                          {rowWeight != null && <span>체중 {trimNumber(rowWeight)}kg</span>}
                          {showWeight && rowWeight == null && isRecorded(row) && <span>체중 미입력</span>}
                          {isAssisted && rowLoad(row) != null && <span>부하 {trimNumber(rowLoad(row) as number)}kg</span>}
                        </span>
                        {showsRir && (
                          <RirTag
                            id={rirTagId(row.clientSetId)}
                            setNumber={badges[rowIndex]}
                            value={row.manualRir}
                            unsaved={row.unsavedRir}
                            isAuto={autoZero}
                            isOpen={rirOpen}
                            onToggle={() => {
                              setRirPicked(null)
                              setExpandedId(null)
                              setRirOpenId(rirOpen ? null : row.clientSetId)
                            }}
                          />
                        )}
                      </div>
                    </div>

                    {rirOpen && (
                      <div
                        ref={showWhole}
                        data-rir-strip
                        className={rirStyles.strip}
                        role="presentation"
                        onKeyDown={(e) => {
                          if (e.key !== 'Escape') return
                          document.getElementById(rirTagId(row.clientSetId))?.focus()
                          setRirOpenId(null)
                        }}
                      >
                        {rirPicker}
                      </div>
                    )}

                    {expanded && (
                      <div ref={showWhole} className={styles.panel}>
                        <div className={styles.fieldRow}>
                          <span className={styles.fieldLabel}>{labelOf(primaryField)}</span>
                          {/* 누르면 휴대폰의 기본 키보드가 뜬다. 중량은 소수점 있는 숫자 키보드 */}
                          <NumberField
                            className={styles.fieldValue}
                            value={row[primaryField]}
                            allowDecimal={primaryField === 'weightKg'}
                            commitSame={row.savedId === null}
                            onCommit={(value) =>
                              patchValue(openedIndex, rowIndex, primaryField, clampField(row, primaryField, value))
                            }
                            aria-label={labelOf(primaryField)}
                          />
                          <span className={styles.fieldUnit}>{FIELD_UNIT[primaryField]}</span>
                          <button
                            type="button"
                            className={styles.pillBtn}
                            onClick={() =>
                              patchValue(
                                openedIndex,
                                rowIndex,
                                primaryField,
                                Math.max(0, (row[primaryField] ?? 0) - step),
                              )
                            }
                          >
                            −{trimNumber(step)}
                          </button>
                          <button
                            type="button"
                            className={styles.pillBtn}
                            onClick={() =>
                              patchValue(
                                openedIndex,
                                rowIndex,
                                primaryField,
                                clampField(row, primaryField, (row[primaryField] ?? 0) + step),
                              )
                            }
                          >
                            +{trimNumber(step)}
                          </button>
                        </div>

                        {hasReps && (
                          <div className={styles.fieldRow}>
                            <span className={styles.fieldLabel}>횟수</span>
                            <NumberField
                              className={styles.fieldValue}
                              value={row.reps}
                              commitSame={row.savedId === null}
                              onCommit={(value) => patchValue(openedIndex, rowIndex, 'reps', clampField(row, 'reps', value))}
                              aria-label="횟수"
                            />
                            <span className={styles.fieldUnit}>회</span>
                            <button
                              type="button"
                              className={styles.pillBtn}
                              onClick={() =>
                                patchValue(
                                  openedIndex,
                                  rowIndex,
                                  'reps',
                                  Math.max(0, (row.reps ?? 0) - 1),
                                )
                              }
                            >
                              −1
                            </button>
                            <button
                              type="button"
                              className={styles.pillBtn}
                              onClick={() =>
                                patchValue(openedIndex, rowIndex, 'reps', clampField(row, 'reps', (row.reps ?? 0) + 1))
                              }
                            >
                              +1
                            </button>
                          </div>
                        )}

                        {kind === 'FAIL' && (
                          <div className={styles.fieldRow}>
                            <span className={styles.fieldLabel}>목표</span>
                            <NumberField
                              className={styles.fieldValue}
                              value={row.targetReps}
                              commitSame={row.savedId === null}
                              onCommit={(value) => patchTarget(openedIndex, rowIndex, value)}
                              aria-label="목표 횟수"
                            />
                            <span className={styles.fieldUnit}>회</span>
                            <button
                              type="button"
                              className={styles.pillBtn}
                              onClick={() => patchTarget(openedIndex, rowIndex, (row.targetReps ?? 0) - 1)}
                            >
                              −1
                            </button>
                            <button
                              type="button"
                              className={styles.pillBtn}
                              onClick={() => patchTarget(openedIndex, rowIndex, (row.targetReps ?? 0) + 1)}
                            >
                              +1
                            </button>
                          </div>
                        )}

                        {canRir && rirPicker}
                        {autoZero && <RirAutoZero />}

                        {!isGtgCard && (
                        <div className={styles.fieldRow}>
                          <span className={styles.fieldLabel}>휴식</span>
                          {/* 숫자만 치면 된다 — 130은 1분 30초, 90은 90초 */}
                          <RestField
                            className={styles.fieldValue}
                            value={row.restSec}
                            onCommit={(seconds) => updateRow(openedIndex, rowIndex, { restSec: seconds })}
                            aria-label="휴식 시간"
                          />
                          <span className={styles.fieldUnit} />
                          <button
                            type="button"
                            className={styles.pillBtn}
                            onClick={() =>
                              updateRow(openedIndex, rowIndex, {
                                restSec: Math.max(0, row.restSec - STEP_REST),
                              })
                            }
                          >
                            −30
                          </button>
                          <button
                            type="button"
                            className={styles.pillBtn}
                            onClick={() =>
                              updateRow(openedIndex, rowIndex, { restSec: row.restSec + STEP_REST })
                            }
                          >
                            +30
                          </button>
                        </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            <div className={styles.focusActions}>
              <button type="button" className={styles.addSet} onClick={() => addRow(openedIndex)}>
                + 세트 추가
              </button>
              <button
                type="button"
                className={styles.batchButton}
                onClick={() => {
                  const base = opened.rows[0]
                  setBatchPrimary(base?.[primaryField] ?? 0)
                  setBatchReps(base?.reps ?? 0)
                  setBatchPicked({})
                  setSheet({ kind: 'batch', card: cardKey(opened) })
                }}
              >
                일괄 수정
              </button>
            </div>
          </div>

          {/* 휴식 띠의 버튼(−30s·+30s·건너뛰기)을 누르다 미끄러져도 종목이 넘어가지 않게 */}
          <div data-no-swipe className={styles.noSwipe}>
            {restBar}
          </div>
        </div>

        {/*
          일괄 수정. 같은 무게로 다섯 세트를 채우는 일이 흔해서, 한 줄씩 고치는
          것보다 고칠 줄을 먼저 정하고 값을 한 번에 넣는 쪽이 빠르다.
        */}
        <BottomSheet
          open={sheet?.kind === 'batch'}
          onClose={closeSheet}
          title={<span className={styles.sheetTitle}>일괄 수정</span>}
        >
          <div className={styles.batchList}>
            {opened.rows.map((row, rowIndex) => (
              <button
                key={row.clientSetId}
                type="button"
                className={styles.batchRow}
                onClick={() =>
                  setBatchPicked((prev) => ({
                    ...prev,
                    [row.clientSetId]: !prev[row.clientSetId],
                  }))
                }
              >
                <span
                  className={`${styles.batchCheck} ${
                    batchPicked[row.clientSetId] ? styles.batchCheckOn : ''
                  }`}
                  aria-hidden="true"
                >
                  {batchPicked[row.clientSetId] ? '✓' : ''}
                </span>
                <span className={styles.batchLabel}>
                  {badges[rowIndex]} · {describeSet(opened.measureType, row)}
                </span>
              </button>
            ))}
          </div>

          <div className={styles.panel}>
            <div className={styles.fieldRow}>
              <span className={styles.fieldLabel}>{labelOf(primaryField)}</span>
              <span className={styles.restValue}>{trimNumber(batchPrimary)}</span>
              <span className={styles.fieldUnit}>{FIELD_UNIT[primaryField]}</span>
              <button
                type="button"
                className={styles.pillBtn}
                onClick={() => setBatchPrimary(Math.max(0, batchPrimary - step))}
              >
                −{trimNumber(step)}
              </button>
              <button
                type="button"
                className={styles.pillBtn}
                onClick={() => setBatchPrimary(batchPrimary + step)}
              >
                +{trimNumber(step)}
              </button>
            </div>

            {hasReps && (
              <div className={styles.fieldRow}>
                <span className={styles.fieldLabel}>횟수</span>
                <span className={styles.restValue}>{batchReps}</span>
                <span className={styles.fieldUnit}>회</span>
                <button
                  type="button"
                  className={styles.pillBtn}
                  onClick={() => setBatchReps(Math.max(0, batchReps - 1))}
                >
                  −1
                </button>
                <button
                  type="button"
                  className={styles.pillBtn}
                  onClick={() => setBatchReps(batchReps + 1)}
                >
                  +1
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className={styles.batchApply}
            disabled={!opened.rows.some((row) => batchPicked[row.clientSetId])}
            onClick={() => {
              opened.rows.forEach((row, rowIndex) => {
                if (!batchPicked[row.clientSetId]) return
                // 세트마다 요청 한 번. 중량과 횟수를 따로 보내면 서버에서 한쪽이 다른 쪽을 덮어쓴다
                const values = hasReps ? { [primaryField]: batchPrimary, reps: batchReps } : { [primaryField]: batchPrimary }
                const reps = hasReps ? batchReps : primaryField === 'reps' ? batchPrimary : null
                // 실패 세트에 목표 이상 횟수를 넣으면 실패가 아니다 — 메인 세트로
                const clearsFail = row.targetReps != null && reps !== null && reps >= row.targetReps
                patchRow(openedIndex, rowIndex, clearsFail ? { ...values, targetReps: null, toFailure: false } : values)
              })
              closeSheet()
            }}
          >
            고른 세트에 적용
          </button>
        </BottomSheet>

        {/* 체크한 세트를 지울 때만 열린다 */}
        <BottomSheet
          open={sheet?.kind === 'removeSet'}
          onClose={closeSheet}
          title={<span className={styles.sheetTitle}>세트 지우기</span>}
        >
          <p className={styles.confirmText}>이미 완료한 세트예요. 정말 지울까요?</p>
          <button
            type="button"
            className={styles.confirmDanger}
            onClick={() => sheet?.kind === 'removeSet' && confirmRemoveRow(sheet.clientSetId)}
          >
            지우기
          </button>
        </BottomSheet>

      </>
    )
  }

  // ── 1단계: 그날 무슨 운동을 했는지. 세트 값은 종목을 눌러야 보인다.
  // 옆으로 밀면 이전·다음 날(‹ ›와 같다). 옮긴 쪽에서 그날 종목이 밀려 들어온다 — 날짜가 key라 새로 그린다
  const daySlideClass =
    daySlide?.day !== dayKey ? '' : daySlide.direction === 'next' ? styles.slideNext : styles.slidePrev
  // 고른 회차의 시작 시각·운동 시간 — "오후 7:12 시작 · 41분". 운동 시간이 있을 때만(나중에 넣은 기록은 저장 시각이 운동한
  // 시각이 아니다). 가져온 회차는 언제 했는지 몰라 "41분"만(결정 기록 D-29). 아직 종목이 없는 회차도 없다
  const viewTimes = session?.rounds?.find((it) => it.round === viewRound)
  // GTG는 시간이 없다 — 세트 수와, 운동 시간·분석에 넣지 않는다는 것만
  const gtgSets = cards
    .filter((card) => card.round === GTG_ROUND)
    .reduce((sum, card) => sum + card.rows.filter((row) => row.savedId !== null).length, 0)
  const roundMeta =
    viewRound === GTG_ROUND
      ? `${gtgSets > 0 ? `${gtgSets}세트 · ` : ''}운동 시간·분석 제외`
      : viewTimes?.durationSec != null
        ? `${viewTimes.startedAt ? `${formatClock(viewTimes.startedAt)} 시작 · ` : ''}${formatDuration(viewTimes.durationSec)}`
        : null
  const roundTabs = roundsShown.map((round) => ({ value: String(round), label: roundLabel(round) }))
  return (
    <>
      <div
        className={`${styles.page} ${styles.swipeArea}`}
        onTouchStart={onSwipeStart}
        onTouchEnd={(e) => {
          const direction = swipeDirection(e)
          if (direction) goToDay(direction === 'next' ? 1 : -1)
        }}
        onTouchCancel={() => {
          swipeStart.current = null
        }}
      >
        <div className={styles.header}>
          <button
            type="button"
            className={styles.headerBack}
            onClick={() => navigate(-1)}
            aria-label="뒤로"
          >
            ←
          </button>

          {/* 끝내는 버튼이 없다. 체크한 세트가 곧 기록이고, 마지막 세트가 곧 끝이다 */}
          <div className={styles.headerNav}>
            <button type="button" className={styles.navArrow} onClick={() => goToDay(-1)} aria-label="하루 전">
              ‹
            </button>
            <div className={styles.dayCenter}>
              <span className={styles.dayTitle}>{formatDayLabel(dayKey)}</span>
              <span className={styles.daySub}>{daySummary}</span>
            </div>
            <button type="button" className={styles.navArrow} onClick={() => goToDay(1)} aria-label="하루 뒤">
              ›
            </button>
          </div>
          {/* 더 보기 — 다른 앱 기록 붙여넣기(「기록가져오기_설계서」 5장) */}
          <button type="button" className={styles.headerBack} onClick={() => setSheet({ kind: 'more' })} aria-label="더 보기">
            ⋮
          </button>
        </div>

        {/* 회차 탭 — 누를 때만 바꾼다. 옆으로 밀기는 날짜 넘기기라 여기서는 받지 않는다 */}
        {showRoundTabs && (
          <div data-no-swipe className={styles.roundTabs}>
            <SegmentedTabs
              items={roundTabs}
              value={String(viewRound)}
              onChange={(value) => setSelectedRound(Number(value))}
              aria-label="회차"
            />
            {roundMeta && <div className={styles.roundMeta}>{roundMeta}</div>}
          </div>
        )}

        {cards.length === 0 ? (
          <div key={dayKey} className={`${styles.emptyBox} ${daySlideClass}`} onAnimationEnd={() => setDaySlide(null)}>
            <div>
              <div className={styles.emptyTitle}>기록된 운동이 없어요</div>
              <div className={styles.emptyNote}>종목을 추가하면 세트를 기록할 수 있어요</div>
            </div>
            <button type="button" className={styles.emptyAdd} onClick={() => setSheet({ kind: 'picker' })}>
              + 종목 추가
            </button>
          </div>
        ) : (
          <div
            key={dayKey}
            ref={listRef}
            data-above-dock
            className={`${styles.listScroll} ${daySlideClass}`}
            onAnimationEnd={() => setDaySlide(null)}
          >
            {visibleCards.map((card, index) => {
              const saved = card.rows.filter((row) => row.savedId !== null)
              const planned = card.rows.length - saved.length
              // 수행률은 이 카드의 줄 기준이다. 세트를 더하거나 빼면 분모도 따라간다
              const done = Math.round((saved.length / card.rows.length) * 100)
              const summary =
                saved.length === 0
                  ? `예정 ${planned}세트 · 아직 기록 없음`
                  : `${saved.length}세트 기록${planned > 0 ? ` · ${planned}세트 예정` : ''} · ${done}%`
              return (
                // 꾹 누르면 들어 올려져 끌어서 순서를 바꾼다. 짧게 누르면 지금처럼 세부 기록으로
                <div
                  key={`${card.exerciseId}-${card.round}-${index}`}
                  data-reorder-index={index}
                  className={`${styles.exRow} ${liftedIndex === index ? styles.exRowLifted : ''}`}
                  style={reorderStyle(index)}
                  {...reorderHandlers}
                >
                  {/* 카드 전체가 세부 기록으로 가는 문이라 따로 화살표를 두지 않는다 */}
                  <button
                    type="button"
                    className={styles.exCard}
                    onClick={() => openCard(card)}
                  >
                    <span className={styles.exCardHead}>
                      <span className={styles.exName}>{card.name}</span>
                      {card.routineTarget ? (
                        <span className={`${styles.typeTag} ${styles.routineTag}`}>루틴</span>
                      ) : (
                        <span className={styles.typeTag}>
                          {card.measureType === 'BODYWEIGHT_REPS' || card.measureType === 'ASSISTED_BODYWEIGHT'
                            ? '체중'
                            : card.measureType === 'TIME'
                              ? '시간'
                              : '웨이트'}
                        </span>
                      )}
                    </span>
                    <span className={styles.exSummary}>{summary}</span>
                  </button>
                  <button
                    type="button"
                    data-no-drag
                    className={styles.exDelete}
                    onClick={() => askRemoveCard(card)}
                    aria-label={`${card.name} 빼기`}
                  >
                    ✕
                  </button>
                </div>
              )
            })}

            <button type="button" className={styles.addExercise} onClick={() => setSheet({ kind: 'picker' })}>
              + 종목 추가
            </button>
          </div>
        )}

        <div data-no-swipe className={styles.noSwipe}>
          {restBar}
        </div>
      </div>

      <BottomSheet
        open={sheet?.kind === 'picker'}
        onClose={closeSheet}
        title={<span className={styles.sheetTitle}>{showRoundTabs ? `${roundLabel(viewRound)}에 종목 추가` : '종목 추가'}</span>}
      >
        <div className={styles.pickerBox}>
          <ExercisePicker
            step={pickerStep}
            onStepChange={setPickerStep}
            onPick={handlePick}
            addedIds={addedIds}
            clearSearchOnPick
            createLabel="만들고 오늘 기록에 넣기"
          />
        </div>
      </BottomSheet>

      {/* ⋮ 메뉴 */}
      <BottomSheet open={sheet?.kind === 'more'} onClose={closeSheet} title={<span className={styles.sheetTitle}>더 보기</span>}>
        <div className={styles.menuList}>
          {/* 하루 기록은 날짜마다 하나다. 오전·오후처럼 다시 운동하면 그 안을 회차로 나눈다(결정 기록 D-22) */}
          <button type="button" className={styles.menuItem} disabled={lastCardRound >= MAX_ROUND} onClick={addRound}>
            <span className={styles.menuItemTitle}>회차 추가</span>
            <span className={styles.menuItemNote}>같은 날 다시 운동하면 회차를 나눠 기록해요</span>
          </button>
          {/* 하루 하나 — 이미 있으면 메뉴에서 뺀다(결정 기록 D-23) */}
          {!hasGtg && (
            <button type="button" className={styles.menuItem} onClick={addGtg}>
              <span className={styles.menuItemTitle}>GTG 추가</span>
              <span className={styles.menuItemNote}>틈틈이 하는 가벼운 세트 — 운동 시간·분석에 넣지 않아요</span>
            </button>
          )}
          {/* 그룹 멤버의 하루 기록과 같은 화면을 내 기록으로. 그룹이 없어도, 그룹 › 내 달력을 거치지 않아도 온다.
              방문 기록을 쌓아 뒤로 가면 이 기록 화면이다. 회차 탭이 있으면 보던 회차로 연다(결정 기록 D-24) */}
          <button
            type="button"
            className={styles.menuItem}
            disabled={!session}
            onClick={() =>
              session &&
              navigate(`${paths.sessionOverview(session.id)}${showRoundTabs ? `?round=${viewRound}` : ''}`)
            }
          >
            <span className={styles.menuItemTitle}>운동 일지 보기</span>
            <span className={styles.menuItemNote}>이날 운동을 종목 그림과 세트로 한 장에 모아 봐요</span>
          </button>
          <button type="button" className={styles.menuItem} onClick={() => navigate(paths.sessionImport)}>
            <span className={styles.menuItemTitle}>다른 앱 기록 붙여넣기</span>
            <span className={styles.menuItemNote}>바디캘린더에서 내보낸 운동 일지를 그대로 붙여넣어요</span>
          </button>
        </div>
      </BottomSheet>

      {/* 기록이 있는 종목을 뺄 때만 열린다. 세트까지 함께 지워지는 일이라 한 번 묻는다 */}
      <BottomSheet
        open={removingCard !== null}
        onClose={closeSheet}
        title={<span className={styles.sheetTitle}>종목 빼기</span>}
      >
        {sheet?.kind === 'removeCard' && removingCard && (
          <>
            <p className={styles.confirmText}>
              <b>{removingCard.name}</b>에 기록한{' '}
              {removingCard.rows.filter((row) => row.savedId !== null).length}세트가 함께
              지워집니다. 되돌릴 수 없어요.
            </p>
            <button
              type="button"
              className={styles.confirmDanger}
              onClick={() => void removeCard(sheet.recordId, removingCard)}
            >
              빼기
            </button>
          </>
        )}
      </BottomSheet>

    </>
  )
}
