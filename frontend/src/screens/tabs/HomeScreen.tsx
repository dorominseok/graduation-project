import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BottomSheet, Chevron, useToast } from '../../components'
import { analysisApi, isApiError, routineApi, workoutApi } from '../../api'
import type { Balance, FeedbackRating, FeedbackReason, MuscleVolume, Routine, SessionSummary } from '../../api'
import { BAR_TICKS, barPercent, basisLabel } from '../analysis/format'
import { fewDaysNote, pairLine } from '../analysis/wording'
import { FeedbackPicker } from '../routine/FeedbackPicker'
import { activeItems, formatRoutineDay, muscleLine } from '../routine/format'
import { useAuth } from '../../auth'
import { fromDateKey } from '../../app/dates'
import { keepTrying } from '../../app/keepTrying'
import { paths } from '../../app/paths'
import { routineSaving } from '../../app/routineSaving'
import { serverIsLate } from '../../app/today'
import { useToday } from '../../app/useToday'
import { heroRoutine, nextShown, withAnswer } from './homeDay'
import type { Counts, DayRoutine, Shown } from './homeDay'
import styles from './home.module.css'

const WEEKDAYS_MON = ['월', '화', '수', '목', '금', '토', '일']

/** 로컬 날짜를 YYYY-MM-DD로. toISOString은 UTC로 바꿔 하루가 밀린다 */
function toDateString(date: Date): string {
  return date.toLocaleDateString('sv-SE')
}

/** 이번 주 월요일. 주는 월요일에 시작한다 */
function mondayOf(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return monday
}

const WEEKDAYS_SUN = ['일', '월', '화', '수', '목', '금', '토']

function formatMonthDay(isoDate: string): string {
  const [, month, day] = isoDate.split('-').map(Number)
  return `${month}월 ${day}일`
}

/** "9월 29일 (화)" */
function formatDayWithWeekday(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return `${month}월 ${day}일 (${WEEKDAYS_SUN[new Date(year, month - 1, day).getDay()]})`
}

/** 오늘과 며칠 떨어졌는지. 시각이 아니라 날짜로 센다 */
function daysSince(isoDate: string, today: Date): number {
  const [year, month, day] = isoDate.split('-').map(Number)
  const then = Date.UTC(year, month - 1, day)
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((now - then) / 86_400_000)
}

/** "랫풀다운: 와이드 그립, 바벨 컬 외 1" — 카드 한 줄에 들어가게 둘까지만 */
function exerciseLine(session: SessionSummary): string {
  const names = session.exercises.map((e) => e.nameKo)
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}` : names.join(', ')
}


/**
 * 인사말 아래 큰 줄. 0을 제목 자리에 크게 띄우지 않는다 — 월초마다 "10월 0회"가
 * 뜨고, 막 가입한 사람에게는 "누적 0회"가 첫 화면이 된다.
 */
function greetingStats(today: Date, counts: Counts): string {
  if (counts.total === 0) return '첫 운동을 기록해볼까요'
  if (counts.month === 0) return `누적 ${counts.total}회`
  return `${today.getMonth() + 1}월 ${counts.month}회 · 누적 ${counts.total}회`
}

/** 같은 말을 이 안에 또 알리지 않는다. 연결이 끊기면 요청이 한꺼번에 실패한다 */
const SAME_NOTICE_MS = 1000
/** 방금 고친 루틴의 저장을 기다리는 시간. 넘으면 먼저 읽고, 저장된 뒤에 한 번 더 읽는다 */
const SAVE_WAIT_MS = 3000

/** 잠시 뒤 다시 받아 볼 만한 실패. 연결이 끊겼거나(0) 서버 쪽 문제다 */
function isPassing(err: unknown): boolean {
  return isApiError(err) && (err.status === 0 || err.status >= 500)
}

/**
 * 홈.
 *
 * <p>맨 위 "오늘 운동" 카드가 루틴 카드다. 받기 전에는 "오늘 루틴 추천받기", 받은 뒤에는 요약과
 * "이 루틴으로 기록"이 주 버튼이다. 직접 기록하는 길은 늘 남긴다.
 *
 * <p>횟수는 운동한 날을 센다(기록이 하루에 하나다). 체크한 세트는 바로 저장되므로 종료 없이 센다.
 *
 * <p>켜 둔 채 날이 바뀌면 새 날의 것을 한 번 다시 받는다(결정 기록 D-38). 새 날의 횟수와 루틴이 다 올 때까지는 전날 것을 둔다.
 * 그동안, 그리고 못 받았을 때는 전날 것임을 날짜로 적는다. 약점·균형은 서로만 맞으면 되어 따로 바뀐다.
 *
 * <p>루틴을 고치고 바로 나왔으면 저장된 뒤에 루틴을 읽는다(결정 기록 D-41).
 */
export function HomeScreen() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { showToast } = useToast()

  const day = useToday()
  // 들어온 날. 그 뒤로 날이 바뀌어 받는 것은 실패하면 스스로 다시 받는다
  const [enteredOn] = useState(day)

  const [counts, setCounts] = useState<Counts | null>(null)
  const [countsLostOn, setCountsLostOn] = useState<string | null>(null)
  // undefined는 아직 읽는 중, null은 못 읽음
  const [analysis, setAnalysis] = useState<{ day: string; volume: MuscleVolume; balance: Balance } | null | undefined>(
    undefined,
  )
  const [routine, setRoutine] = useState<DayRoutine | null>(null)
  // 저장되기 전에 읽은 루틴을 다시 읽은 횟수
  const [routineAgain, setRoutineAgain] = useState(0)
  const [shown, setShown] = useState<Shown | null>(null)
  // 답하기 시작한 루틴. 저장될 때까지 그대로 둔다 — 날이 바뀌어도 고르던 것이 사라지지 않게
  const [replying, setReplying] = useState<DayRoutine | null>(null)
  // 다음 방문에 한 번 묻는 지난 루틴
  const [pending, setPending] = useState<Routine | null>(null)
  const [answering, setAnswering] = useState(false)

  const next = nextShown(day, shown, { counts, countsLostOn, routine })
  if (next !== shown) setShown(next)
  // 처음 들어왔을 때는 루틴을 기다리지 않고 횟수부터 보인다
  const view = shown?.counts ?? counts
  // 숫자가 전날 것이다 — 받는 중이거나 못 받았다. 날이 바뀐 것은 알므로 "오늘"·"이번 주"라고 하지 않는다
  const old = view !== null && view.day !== day
  const hero = shown && heroRoutine(shown, replying)

  const today = fromDateKey(view?.day ?? day)
  const monday = mondayOf(today)

  const fail = useCallback(
    (err: unknown) => {
      if (!isApiError(err)) throw err
      showToast({ message: err.message, tone: 'danger' })
    },
    [showToast],
  )

  const told = useRef({ message: '', at: 0 })
  const loadFailed = useCallback(
    (err: unknown, silent = false) => {
      if (isApiError(err)) {
        if (silent || (err.message === told.current.message && Date.now() - told.current.at < SAME_NOTICE_MS)) return
        told.current = { message: err.message, at: Date.now() }
      }
      fail(err)
    },
    [fail],
  )

  // 셋으로 나눠 받는다. 하나를 못 받아도 나머지는 보여야 하고, 다시 받을 때 그 묶음만 받는다
  useEffect(() => {
    const now = fromDateKey(day)
    const retryAfter = (err: unknown) => day !== enteredOn && isPassing(err)
    const stops = [
      keepTrying(window, {
        day,
        load: () =>
          Promise.all([
            workoutApi.getHistory({ from: toDateString(new Date(now.getFullYear(), now.getMonth(), 1)), to: day, size: 1 }),
            // 날짜를 생략하면 서버가 최근 30일만 보므로 시작일을 아주 앞으로 둔다
            workoutApi.getHistory({ from: '2000-01-01', to: day, size: 2 }),
            workoutApi.getHistory({ from: toDateString(mondayOf(now)), to: day, size: 7 }),
          ]),
        done: ([month, total, week]) =>
          setCounts({
            day,
            month: month.page.totalElements,
            total: total.page.totalElements,
            week: week.content,
            recent: total.content,
          }),
        failed: (err, silent) => {
          setCountsLostOn(day)
          loadFailed(err, silent)
        },
        retryAfter,
      }),
      keepTrying(window, {
        day,
        load: () => Promise.all([analysisApi.getMuscleVolume(), analysisApi.getBalance()]),
        isLate: (data, sentAt) => data.some((d) => serverIsLate(d.referenceDate, sentAt)),
        done: ([volume, balance]) => setAnalysis({ day, volume, balance }),
        failed: (err, silent) => {
          setAnalysis((prev) => prev ?? null)
          loadFailed(err, silent)
        },
        retryAfter,
      }),
    ]
    return () => stops.forEach((stop) => stop())
  }, [day, enteredOn, loadFailed])

  useEffect(
    () =>
      keepTrying(window, {
        day,
        load: async () => {
          const saved = await routineSaving.settled(SAVE_WAIT_MS)
          if (!saved) void routineSaving.settled().then(() => setRoutineAgain((n) => n + 1))
          return routineApi.getToday()
        },
        isLate: (data, sentAt) => data !== null && serverIsLate(data.routineDate, sentAt),
        // 서버가 아직 전날이면 어제 루틴이다. 새 날의 루틴은 서버의 날이 바뀐 뒤에야 생기므로 아직 없는 것이 맞다
        done: (data, late) => setRoutine({ day, value: late ? null : data }),
        failed: (err, silent) => {
          // 다시 읽다 실패했으면 읽어 둔 루틴은 남긴다
          setRoutine((prev) => (prev?.day === day && prev.value ? prev : { day, value: undefined }))
          loadFailed(err, silent)
        },
        retryAfter: (err) => day !== enteredOn && isPassing(err),
      }),
    [day, enteredOn, loadFailed, routineAgain],
  )

  // 지난 루틴은 홈에 들어올 때 한 번만 묻는다. 보고 있는 화면에 창이 저절로 뜨면 닫는 것이 건너뛰기가 된다
  useEffect(() => {
    let alive = true
    routineApi
      .getFeedbackPending()
      .then((past) => {
        if (alive) setPending(past)
      })
      .catch((err: unknown) => {
        if (alive) loadFailed(err)
      })
    return () => {
      alive = false
    }
  }, [loadFailed])

  const answerToday = async (rating: FeedbackRating, reason?: FeedbackReason) => {
    if (!hero?.value || answering) return
    setReplying(hero)
    setAnswering(true)
    try {
      const answered = await routineApi.sendFeedback(hero.value.id, { rating, reason })
      // 새 날의 것을 못 받아 전날 루틴을 보이는 중이면 받은 것과 보이는 것이 다르다. 둘 다 적는다
      setRoutine((now) => now && withAnswer(now, answered))
      setShown((now) => now && { ...now, routine: withAnswer(now.routine, answered) })
      setReplying(null)
      // 카드가 새 날로 바뀌면 고맙다는 줄도 함께 사라진다
      if (toDateString(new Date()) !== hero.day) showToast({ message: '답해주셔서 고마워요' })
    } catch (err) {
      // 다시 보내도 소용없으면(이미 답함) 놓아준다. 아니면 고른 것을 둔 채 다시 보낼 수 있게
      if (!isPassing(err)) setReplying(null)
      fail(err)
    } finally {
      setAnswering(false)
    }
  }

  /**
   * 지난 루틴 답하기. 시트를 그냥 닫아도 건너뛴 것으로 남긴다 — 다음 방문에 또 물으면
   * "한 번만 묻는다"가 깨진다.
   */
  const answerPending = async (body: { rating?: FeedbackRating; reason?: FeedbackReason; skipped?: boolean }) => {
    if (!pending || answering) return
    const target = pending
    setPending(null)
    setAnswering(true)
    try {
      await routineApi.sendFeedback(target.id, body)
      if (!body.skipped) showToast({ message: '답해주셔서 고마워요' })
    } catch (err) {
      fail(err)
    } finally {
      setAnswering(false)
    }
  }

  const weekDays = new Set(view?.week.map((s) => s.performedOn))
  // 오늘 기록. 세트가 있는 날만 히스토리에 오므로, 있으면 오늘 이미 운동한 것이다
  const todayRecord = old ? undefined : view?.week.find((s) => s.performedOn === day)

  const analysisBasis = (from: string, volume: MuscleVolume) =>
    from === day ? basisLabel(volume) : `${formatMonthDay(from)} 기준`

  return (
    <div className={styles.page}>
      {/* 헤더는 두지 않는다. "홈"이라는 글자는 탭바가 이미 말하고 있다 */}
      <div className={styles.greeting}>
        <div className={styles.greetingName}>{user ? `${user.nickname}님` : '안녕하세요'}</div>
        <div className={styles.greetingStats}>{view ? greetingStats(today, view) : ' '}</div>
        {old && countsLostOn === day && (
          <div className={styles.greetingNote}>새 기록을 받지 못해 {formatMonthDay(view.day)}까지의 기록이에요</div>
        )}
      </div>

      {/* 시작·종료가 없어서 오늘 이미 운동했으면 같은 기록에 이어서 쌓는다 */}
      {view && hero && (
        <div className={styles.hero}>
          {!hero.value ? (
            <>
              <div className={styles.heroTitle}>오늘 운동</div>
              <div className={styles.heroSub}>
                {todayRecord
                  ? `${todayRecord.exerciseCount}종목 · ${todayRecord.setCount}세트 기록했어요`
                  : restLine(view.recent[0], old ? null : today)}
              </div>
              {/* 만드는 동안은 따로 화면을 둔다 — LLM이면 몇 초 걸린다 */}
              <button type="button" className={styles.start} onClick={() => navigate(paths.routineCreating)}>
                오늘 루틴 추천받기
              </button>
              <button type="button" className={styles.heroSecondary} onClick={() => navigate(paths.session)}>
                {todayRecord ? '이어서 기록' : '직접 기록하기'}
              </button>
            </>
          ) : (
            <TodayRoutine
              routine={hero.value}
              past={hero.day !== day}
              answering={answering}
              onRecord={(routine) =>
                routine && hero.day === day
                  ? navigate(paths.sessionOfRoutine(routine.routineDate), { state: { fromRoutine: true } })
                  : navigate(paths.session)
              }
              onOpen={(id) => navigate(paths.routineDetail(id))}
              onReply={() => setReplying(hero)}
              onAnswer={(rating, reason) => void answerToday(rating, reason)}
            />
          )}
        </div>
      )}

      {analysis && <WeaknessCard volume={analysis.volume} basis={analysisBasis(analysis.day, analysis.volume)} />}
      {analysis && analysis.volume.confidence.workoutDayCount > 0 && (
        <BalanceCard balance={analysis.balance} basis={analysisBasis(analysis.day, analysis.volume)} />
      )}

      {view && analysis !== undefined && (
        <div className={styles.card}>
          <div className={styles.cardLabel}>{old ? `주간 운동 · ${formatMonthDay(view.day)} 기준` : '이번 주 운동'}</div>
          <div className={styles.weekCount}>{view.week.length}회</div>
          <div className={styles.weekStrip}>
            {WEEKDAYS_MON.map((label, i) => {
              const date = new Date(monday)
              date.setDate(monday.getDate() + i)
              const key = toDateString(date)
              return (
                <div key={label} className={styles.weekDay}>
                  <span className={styles.weekDayLabel}>{label}</span>
                  <span
                    className={[
                      styles.weekDot,
                      weekDays.has(key) ? styles.weekDotOn : '',
                      key === day ? styles.weekDotToday : '',
                    ].join(' ')}
                    aria-label={`${label}요일 ${weekDays.has(key) ? '운동함' : '기록 없음'}`}
                  />
                </div>
              )
            })}
          </div>
        </div>
      )}

      {view && analysis !== undefined && (
        <div className={styles.card}>
          <div className={styles.cardLabel}>최근 기록</div>
          {view.recent.length === 0 ? (
            <div className={styles.weakEmpty}>운동한 날이 여기 쌓여요</div>
          ) : (
            <ul className={styles.recentList}>
              {view.recent.map((session) => (
                <li key={session.id}>
                  <button
                    type="button"
                    className={styles.recentItem}
                    onClick={() => navigate(paths.sessionDetail(session.id))}
                  >
                    <span className={styles.recentText}>
                      <span className={styles.recentDate}>{formatDayWithWeekday(session.performedOn)}</span>
                      <span className={styles.recentMeta}>
                        {exerciseLine(session)} · {session.setCount}세트
                      </span>
                    </span>
                    <Chevron />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <button type="button" className={styles.browse} onClick={() => navigate(paths.exerciseList)}>
        운동 종목 둘러보기 →
      </button>

      <BottomSheet
        open={pending !== null}
        onClose={() => void answerPending({ skipped: true })}
        title={<span className={styles.sheetTitle}>지난 루틴 어땠어요?</span>}
      >
        {pending && (
          <>
            <div className={styles.sheetNote}>
              {formatRoutineDay(pending.routineDate)} · {muscleLine(pending)}
            </div>
            <FeedbackPicker
              disabled={answering}
              onSubmit={(rating, reason) => void answerPending({ rating, reason })}
            />
            <button
              type="button"
              className={styles.sheetSkip}
              onClick={() => void answerPending({ skipped: true })}
            >
              건너뛰기
            </button>
          </>
        )}
      </BottomSheet>
    </div>
  )
}

interface TodayRoutineProps {
  routine: Routine
  /** 전날 루틴이다 — 답하는 사이 날이 바뀌었거나 새 날의 것을 아직 못 받았다 */
  past: boolean
  answering: boolean
  /** 루틴을 주면 그 루틴의 기록, null이면 직접 기록하기 */
  onRecord: (routine: Routine | null) => void
  onOpen: (routineId: number) => void
  onReply: () => void
  onAnswer: (rating: FeedbackRating, reason?: FeedbackReason) => void
}

/**
 * 오늘 루틴 요약. 무엇을 할지는 루틴 화면이 말하고, 여기는 부위 · 종목 수 · 세트 수와
 * 얼마나 했는지만 둔다. 루틴 부위를 체크한 날은 카드 아래에서 바로 만족도를 묻는다.
 */
function TodayRoutine({ routine, past, answering, onRecord, onOpen, onReply, onAnswer }: TodayRoutineProps) {
  const items = activeItems(routine)
  const answered = routine.feedback.rating !== null
  const title = past ? `${formatRoutineDay(routine.routineDate)} 루틴` : '오늘 루틴'

  // 담을 부위가 없어 쉬어 가는 날. 왜 없는지(회복 중인지, 이미 많이 했는지)를 두고 직접 기록하는 길을 남긴다
  if (items.length === 0) {
    return (
      <>
        <div className={styles.heroTitle}>{title}</div>
        <div className={styles.heroSub}>{routine.reason ?? routine.comment}</div>
        <button type="button" className={styles.start} onClick={() => onRecord(null)}>
          직접 기록하기
        </button>
      </>
    )
  }

  const progress = routine.totalSets > 0 ? Math.min(100, (routine.doneSets / routine.totalSets) * 100) : 0

  return (
    <>
      <button type="button" className={styles.heroHead} onClick={() => onOpen(routine.id)}>
        <span className={styles.heroTitle}>{title}</span>
        <span className={styles.cardMore}>
          루틴 보기
          <Chevron />
        </span>
      </button>
      <div className={styles.heroMuscles}>{muscleLine(routine)}</div>
      <div className={styles.heroMeta}>
        {items.length}종목 · {routine.totalSets}세트
        {routine.doneSets > 0 && ` · ${routine.doneSets}세트 했어요`}
      </div>
      {routine.doneSets > 0 && (
        <span className={styles.progressTrack} aria-hidden="true">
          <span className={styles.progressFill} style={{ width: `${progress}%` }} />
        </span>
      )}
      <button type="button" className={styles.start} onClick={() => onRecord(routine)}>
        {past ? '직접 기록하기' : routine.doneSets > 0 ? '이어서 기록' : '이 루틴으로 기록'}
      </button>

      {routine.askFeedback && (
        <div className={styles.heroFeedback}>
          <div className={styles.heroFeedbackTitle}>{past ? '지난 루틴 어땠어요?' : '오늘 루틴 어땠어요?'}</div>
          {/* 루틴이 바뀌면 고르던 것을 버린다. 앞 루틴의 "별로"가 다음 루틴에 보내지지 않게 */}
          <FeedbackPicker key={routine.id} disabled={answering} onStart={onReply} onSubmit={onAnswer} />
        </div>
      )}
      {answered && (
        <div className={styles.heroThanks}>{past ? '지난' : '오늘'} 루틴에 답해주셔서 고마워요</div>
      )}
    </>
  )
}

/**
 * 약점.
 *
 * <p>얼마나 부족한지(주당 세트 + 막대)와 할 수 있는 일을 한 줄에 둔다. 행을 누르면 오늘 기록
 * 화면이 그 부위 종목 시트를 연 채로 열린다. 막대는 판정 단위인 <b>하위 부위</b>에만 그린다 —
 * 상위 6종에 칠하면 "팔 · 최적"이 삼두 0세트를 가린다.
 *
 * <p>"보완하세요"라고 적지는 않는다. 판정은 부족하다는 데까지만 알리고, 무엇을 할지는 루틴의 몫이다.
 */
/** 접힌 상태에서 보일 막대 수. 아홉 곳이 다 나오면 홈의 나머지 카드가 한참 밀린다 */
const WEAK_ROWS = 3

function WeaknessCard({ volume, basis }: { volume: MuscleVolume; basis: string }) {
  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)
  const goAnalysis = () => navigate(paths.analysis)
  // 오늘 기록 화면을 그 부위 종목 시트가 열린 채로 연다
  const openPick = (key: string, label: string) =>
    navigate(`${paths.session}?pick=${key}&pickLabel=${encodeURIComponent(label)}`)

  const head = (label: string) => (
    <button type="button" className={styles.cardHeadButton} onClick={goAnalysis}>
      <span className={styles.cardLabel}>{label}</span>
      <span className={styles.cardMore}>
        분석 보기
        <Chevron />
      </span>
    </button>
  )

  if (volume.confidence.workoutDayCount === 0) {
    return (
      <div className={styles.card}>
        {head('약점')}
        <div className={styles.weakEmpty}>본세트를 기록하면 부족한 부위를 알려드려요</div>
      </div>
    )
  }

  // 부족과 권장 이하를 같이 띄운다 — 둘 다 더 해야 하는 건 같다. 가장 덜 한 곳부터
  // 세우면 부족(주 4세트 미만)이 자연히 위로 온다. 같은 "부족"이어도 0세트와 3세트는 다르다
  const lacking = volume.tiers
    .flatMap((t) => t.children)
    .filter((c) => c.verdict === 'INSUFFICIENT' || c.verdict === 'BELOW_RECOMMENDED')
    .sort((a, b) => a.weeklySets - b.weeklySets)
  const insufficientCount = lacking.filter((c) => c.verdict === 'INSUFFICIENT').length
  const belowCount = lacking.length - insufficientCount
  const title = [
    insufficientCount > 0 ? `부족 ${insufficientCount}` : null,
    belowCount > 0 ? `권장 이하 ${belowCount}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className={styles.card}>
      {head(`약점 · ${basis}`)}

      {lacking.length === 0 ? (
        <div className={styles.weakTitle}>모든 부위가 권장 구간이에요</div>
      ) : (
        <>
          <div className={styles.weakTitle}>{title}</div>
          <ul className={styles.weakList}>
            {/* 펼치면 전부 막대로 그린다. 권장 이하야말로 10까지 얼마 남았는지가 막대로 보여야
                한다 — 나머지를 칩으로 줄였더니 같은 정보를 두 가지로 그리게 됐다. 기본은 접어둔다 */}
            {(expanded ? lacking : lacking.slice(0, WEAK_ROWS)).map((c) => {
              const tone = c.verdict === 'INSUFFICIENT' ? styles.toneDanger : styles.toneWarn
              return (
                <li key={c.key}>
                  <button
                    type="button"
                    className={styles.weakRow}
                    onClick={() => openPick(c.key, c.label)}
                  >
                    <span className={styles.weakRowHead}>
                      <span className={styles.weakName}>{c.label}</span>
                      {/* 색만으로 가르지 않고 판정 이름을 같이 적는다 */}
                      <span className={`${styles.weakSets} ${tone}`}>
                        주 {c.weeklySets}세트 · {c.verdictLabel}
                      </span>
                      <span className={styles.weakLink}>
                        오늘 운동에 추가
                        <Chevron />
                      </span>
                    </span>
                    <span className={styles.weakTrack} aria-hidden="true">
                      {BAR_TICKS.map((tick) => (
                        <span key={tick} className={styles.weakTick} style={{ left: `${barPercent(tick)}%` }} />
                      ))}
                      {c.weeklySets > 0 && (
                        <span
                          className={`${styles.weakFill} ${tone}`}
                          style={{ width: `${barPercent(c.weeklySets)}%` }}
                        />
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {lacking.length > WEAK_ROWS && (
            <button
              type="button"
              className={styles.weakToggle}
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? '접기' : `${lacking.length - WEAK_ROWS}곳 더 보기`}
              <span className={`${styles.weakToggleIcon} ${expanded ? styles.weakToggleOpen : ''}`}>
                <Chevron />
              </span>
            </button>
          )}
          <div className={styles.weakScale}>눈금 주 4 · 10 · 20세트 — 10세트부터 권장 구간</div>
        </>
      )}

      {volume.confidence.level === 'LOW' && (
        <div className={styles.weakNote}>{fewDaysNote(volume.confidence.workoutDayCount)}</div>
      )}
    </div>
  )
}

/**
 * 오늘 운동 카드의 한 줄. 무엇을 했는지는 최근 기록 카드가 말하므로 여기서는
 * 얼마나 쉬었는지만 적는다. 기록이 전날 것이면(today가 null) 며칠 전인지 셀 수 없어 날짜로 적는다.
 */
function restLine(last: SessionSummary | undefined, today: Date | null): string {
  if (!last) return '첫 운동을 시작해보세요'
  if (!today) return `마지막 운동 ${formatDayWithWeekday(last.performedOn)}`
  const days = daysSince(last.performedOn, today)
  if (days === 1) return '마지막 운동은 어제예요'
  return `마지막 운동 ${days}일 전 · ${formatMonthDay(last.performedOn)}`
}

type Pair = Balance['pairs'][number]

const PAIR_VERDICT_CLASS: Record<Pair['verdict'], string> = {
  BALANCED: styles.pillGood,
  IMBALANCED: styles.pillDanger,
  INSUFFICIENT_DATA: styles.pillNeutral,
}

/**
 * 균형 — 밀기/당기기, 상체/하체.
 *
 * <p>약점 카드와 나눈 것은 "어느 부위가 부족한가"와 "양쪽이 맞는가"가 다른 질문이라서다.
 * 정상일 때도 균형을 봤다는 것이 보이게 두 쌍을 늘 같이 보여준다.
 */
function BalanceCard({ balance, basis }: { balance: Balance; basis: string }) {
  const navigate = useNavigate()

  return (
    <button type="button" className={styles.card} onClick={() => navigate(paths.analysis)}>
      <div className={styles.cardHead}>
        <span className={styles.cardLabel}>균형 · {basis}</span>
        <Chevron />
      </div>

      {balance.pairs.map((pair) => {
        const max = Math.max(pair.left.perMuscleSets, pair.right.perMuscleSets, 1)
        return (
          <div key={pair.key} className={styles.pair}>
            <div className={styles.pairHead}>
              <span className={styles.pairTitle}>{pair.label}</span>
              <span className={styles.pairLine}>{pairLine(pair, balance.ratioThreshold)}</span>
              <span className={`${styles.pill} ${PAIR_VERDICT_CLASS[pair.verdict]}`}>{pair.verdictLabel}</span>
            </div>
            {/* 가운데 축에서 양쪽으로 자란다. 축 쪽은 각지고 바깥 끝만 둥글다 */}
            <div className={styles.diverge} aria-hidden="true">
              <span className={styles.half}>
                <span
                  className={`${styles.sideBar} ${styles.sideLeft}`}
                  style={{ width: `${(pair.left.perMuscleSets / max) * 100}%` }}
                />
              </span>
              <span className={styles.axis} />
              <span className={`${styles.half} ${styles.halfRight}`}>
                <span
                  className={`${styles.sideBar} ${styles.sideRight}`}
                  style={{ width: `${(pair.right.perMuscleSets / max) * 100}%` }}
                />
              </span>
            </div>
            <div className={styles.sideLabels}>
              <span>
                {pair.left.label} {pair.left.perMuscleSets}
              </span>
              <span>
                {pair.right.label} {pair.right.perMuscleSets}
              </span>
            </div>
          </div>
        )
      })}

      <div className={styles.weakScale}>부위당 주 평균 세트 · {balance.ratioThreshold}배까지 정상</div>
    </button>
  )
}
