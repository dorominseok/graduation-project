import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { analysisApi, isApiError } from '../../api'
import type { MuscleGroupKey, Recovery, RecoveryMuscle, RecoveryState } from '../../api'
import { paths } from '../../app/paths'
import { useToast } from '../../components'
import type { BodyMap as BodyMapComponent } from './body/BodyMap'
import { formatMonthDay } from './format'
import shared from './analysis.module.css'
import styles from './recovery.module.css'

/** 범례 — 남은 피로의 구간(결정 기록 D-27). 많이 지친 쪽부터 */
const LEGEND: { state: RecoveryState; label: string }[] = [
  { state: 'HIGH', label: '70% 이상' },
  { state: 'MEDIUM', label: '40~69%' },
  { state: 'LOW', label: '1~39%' },
  { state: 'RECOVERED', label: '회복됨' },
]

const SWATCH_CLASS: Record<RecoveryState, string> = {
  HIGH: styles.high,
  MEDIUM: styles.medium,
  LOW: styles.low,
  RECOVERED: styles.recovered,
}

/** 화면에 열어 둔 동안 피로를 다시 계산하는 간격 */
const TICK_MS = 60_000

/**
 * 지금 남은 피로(0~100). 서버(`RecoveryEvaluation.fatiguePct`)와 같은 계산이다 — 마지막 운동 시각에 100, 회복 시간이 지나면 0.
 * 0은 회복 시간이 다 지났을 때뿐이고, 운동 시각이 아직 오지 않았으면(오늘 낮에 가져온 일지는 18시) 그때까지 100이다.
 */
function fatigueAt(trainedAt: string | null, recoveryHours: number, now: number): number {
  if (trainedAt === null || recoveryHours <= 0) return 0
  const total = recoveryHours * 3600_000
  const elapsed = Math.max(0, now - new Date(trainedAt).getTime())
  if (elapsed >= total) return 0
  return Math.max(1, Math.round((100 * (total - elapsed)) / total))
}

/** 색 구간 — 서버의 `RecoveryEvaluation.stateOf`와 같다 */
function stateOf(pct: number): RecoveryState {
  if (pct >= 70) return 'HIGH'
  if (pct >= 40) return 'MEDIUM'
  return pct > 0 ? 'LOW' : 'RECOVERED'
}

/** 0 → "오늘", 1 → "어제", 그 뒤로는 "n일 전" */
function agoLabel(daysSince: number): string {
  if (daysSince === 0) return '오늘'
  if (daysSince === 1) return '어제'
  return `${daysSince}일 전`
}

/**
 * 운동 시각이 아직 오지 않았는지 — 오늘 낮에 가져온 일지는 18시로 보지만 실제로 언제 했는지는 모른다. 휴대폰 시계가 서버보다
 * 조금 늦을 수 있어, 방금 체크한 세트까지 걸리지 않게 1분은 봐준다.
 */
function isAhead(trainedAt: string, now: number): boolean {
  return new Date(trainedAt).getTime() - now > TICK_MS
}

/** "오늘 오후 7:10" · "어제 오전 9:05" · "11월 30일 오후 6:00" */
function whenLabel(iso: string, now: number): string {
  const at = new Date(iso)
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((day(new Date(now)) - day(at)) / 86_400_000)
  const clock = at.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })
  const date = days === 0 ? '오늘' : days === 1 ? '어제' : `${at.getMonth() + 1}월 ${at.getDate()}일`
  return `${date} ${clock}`
}

/** 다 회복될 때까지 — "약 26시간 남음", 한 시간이 안 남았으면 "곧 회복" */
function remainingLabel(recoveredAt: string, now: number): string {
  const hours = Math.ceil((new Date(recoveredAt).getTime() - now) / 3600_000)
  return hours <= 1 ? '곧 회복' : `약 ${hours}시간 남음`
}

/** 받침이 있으면 "이", 없으면 "가". "가슴이" · "삼두가" */
function subjectParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? '이' : '가'
}

/**
 * 상세 카드의 한 줄 설명. 오늘 루틴에서 빠지는지는 서버가 루틴과 같은 함수로 정해 준다(피로 30% 이상인 부위와 그 묶음).
 * 루틴은 묶음을 통째로 빼서, 회복된 삼두도 가슴 때문에 빠진다 — 그때는 누구 때문인지를 적는다.
 *
 * <p>서버가 정한 뒤 열어 둔 동안 기준 아래로 내려간 부위는 이유로 적지 않는다 — "피로도 29%"와 "30% 이상이라 빠져요"가 같이 뜬다.
 *
 * <p>빠지지 않는 부위에 "오늘 루틴에 들어가요"라고는 적지 않는다. 회복 때문에 빠지지 않는다는 것까지만 알고, 오늘 루틴이 어느
 * 묶음을 고를지는 여기서 알 수 없다.
 */
function noteOf(muscle: LiveMuscle, muscles: LiveMuscle[], threshold: number): string | null {
  if (muscle.routineExclusionReason === 'SELF_RECOVERING') {
    return muscle.live >= threshold ? `피로도가 ${threshold}% 이상이라 오늘 루틴에서 빠져요` : null
  }
  if (muscle.routineExclusionReason === 'BUNDLE_RECOVERING') {
    const names = muscles.filter((m) => muscle.routineExcludedBy.includes(m.key) && m.live >= threshold).map((m) => m.label)
    if (names.length === 0) return null
    return `${names.join(', ')}${subjectParticle(names[names.length - 1])} 회복 중이라 오늘 루틴에서 같이 빠져요`
  }
  // 종아리·전완은 루틴이 원래 고르지 않는 부위라 "빠진다"고 하면 틀린 말이 된다
  if (muscle.live > 0 && !muscle.judged) return '루틴이 따로 고르지 않는 부위예요'
  return null
}

/** 화면에 그리는 부위 — 서버 값에 지금 시각의 피로와 그 색을 얹는다 */
type LiveMuscle = RecoveryMuscle & { live: number }

/**
 * 서버가 "피로가 기준 이상이라 빠진다"고 한 뒤, 열어 둔 동안 기준 아래로 내려간 부위. 비어 있지 않으면 루틴 제외를 다시 물어야
 * 한다 — 그 부위와 같은 묶음까지 풀리는지는 서버만 안다.
 */
function crossedKeys(recovery: Recovery, now: number): string {
  return recovery.muscles
    .filter((m) => m.routineExclusionReason === 'SELF_RECOVERING')
    .filter((m) => fatigueAt(m.trainedAt, recovery.recoveryHours, now) < recovery.routineThresholdPct)
    .map((m) => m.key)
    .join()
}

function Swatch({ state }: { state: RecoveryState }) {
  return <span className={`${styles.swatch} ${SWATCH_CLASS[state]}`} aria-hidden="true" />
}

/**
 * 회복 서브탭 — 부위별 남은 피로를 앞·뒤 그림으로(결정 기록 D-27).
 *
 * <p>마지막으로 운동한 시각에 피로 100%, 회복 시간(48시간) 동안 고르게 줄어 0%가 된다. 서버가 운동 시각을 주고 화면이 지금 시각으로
 * 계산해, 열어 둔 동안에도 1분마다 줄어든다. 오늘 루틴에서 빠지는지는 서버가 루틴과 같은 함수로 정한다 — 열어 둔 동안 기준을
 * 지난 부위가 생기면 그때 한 번만 다시 받는다.
 *
 * <p>그림의 팔 부위는 손가락보다 작다. 그래서 피로도가 남은 부위는 그림 아래 카드에 한 줄씩(이름 · 막대 · %) 두고, 줄을 눌러도
 * 같은 부위가 골라진다. 그림의 색을 글로 옮긴 것이기도 하다.
 */
export function RecoveryView() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [loaded, setLoaded] = useState<{ recovery: Recovery; BodyMap: typeof BodyMapComponent } | null>(null)
  const [failed, setFailed] = useState(false)
  /** 직접 고른 부위. 고르기 전에는 가장 지친 부위를 보여 준다 */
  const [picked, setPicked] = useState<MuscleGroupKey | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const detailRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let alive = true
    const load = async () => {
      // 그림 경로(60KB)는 이 서브탭에서만 쓴다. 앱 본체에 실으면 모든 화면의 첫 로딩이 그만큼
      // 무거워져서 여기서 따로 받는다. 못 받으면(연결 끊김, 새 버전이 배포된 뒤의 옛 화면) null
      const body = import('./body/BodyMap').catch(() => null)
      try {
        const recovery = await analysisApi.getRecovery()
        const BodyMap = (await body)?.BodyMap
        if (!alive) return
        if (BodyMap) setLoaded({ recovery, BodyMap })
        else setFailed(true)
        setNow(Date.now())
      } catch (err) {
        if (!isApiError(err)) throw err
        showToast({ message: err.message, tone: 'danger' })
        if (alive) setFailed(true)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [showToast])

  // 열어 둔 동안에도 피로가 줄어드는 게 보이게
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(timer)
  }, [])

  // 기준(30%)을 지난 부위가 생겼을 때만 다시 받는다. 값이 바뀔 때 한 번이라, 휴대폰 시계가 서버와 달라도 되풀이해 묻지 않는다.
  // 못 받으면 보던 화면을 그대로 둔다 — 피로도는 화면이 계산하고, 틀리게 된 안내는 noteOf가 감춘다
  const crossed = loaded ? crossedKeys(loaded.recovery, now) : ''
  useEffect(() => {
    if (crossed === '') return
    let alive = true
    const refresh = async () => {
      try {
        const recovery = await analysisApi.getRecovery()
        if (alive) setLoaded((prev) => prev && { ...prev, recovery })
      } catch (err) {
        if (!isApiError(err)) throw err
      }
    }
    void refresh()
    return () => {
      alive = false
    }
  }, [crossed])

  if (!loaded) {
    return <div className={shared.status}>{failed ? '회복 상태를 불러오지 못했어요' : '불러오는 중…'}</div>
  }

  const { recovery: data, BodyMap } = loaded
  const { recoveryHours, routineThresholdPct } = data
  const muscles: LiveMuscle[] = data.muscles.map((m) => {
    const live = fatigueAt(m.trainedAt, recoveryHours, now)
    return { ...m, live, state: stateOf(live) }
  })

  const header = (
    <div className={shared.periodBlock}>
      <div className={shared.period}>오늘 회복 상태 · {formatMonthDay(data.date)}</div>
      <div className={shared.periodSub}>운동한 시각으로 짐작한 값이에요 · 워밍업·GTG 제외</div>
    </div>
  )

  // 회복을 계산할 세트가 최근에 하나도 없으면 전부 "회복됨"이다. 틀린 말은 아니지만 알려 줄 게 없으니
  // 회색 그림과 안내만 둔다. 워밍업이나 GTG만 기록한 사람도 여기로 온다 — 기록이 없다고 하지 않는다(결정 기록 D-35)
  if (muscles.every((m) => m.lastTrainedOn === null)) {
    return (
      <>
        {header}
        <section className={styles.mapCard}>
          <div className={styles.figures} aria-hidden="true">
            <BodyMap side="front" muscles={muscles} />
            <BodyMap side="back" muscles={muscles} />
          </div>
          <div className={styles.emptyText}>
            <div className={shared.emptyTitle}>회복을 계산할 최근 기록이 없어요</div>
            <div className={shared.emptyBody}>워밍업·GTG가 아닌 세트를 기록하면 부위별 피로도를 그림에 색으로 알려드려요</div>
            <button type="button" className={shared.emptyButton} onClick={() => navigate(paths.session)}>
              운동 기록하기
            </button>
          </div>
        </section>
      </>
    )
  }

  // 피로가 남은 부위 — 많이 남은 쪽부터. 처음 열면 가장 지친 부위를 보여 준다
  const tired = muscles.filter((m) => m.live > 0).sort((a, b) => b.live - a.live)
  const selectedKey = picked ?? tired[0]?.key ?? null
  const selected = muscles.find((m) => m.key === selectedKey) ?? null
  const note = selected && noteOf(selected, muscles, routineThresholdPct)

  // 작은 화면에서는 상세가 그림 아래로 밀려 있어, 그림을 눌러도 바뀐 게 안 보인다.
  // 가려져 있을 때만 보이는 데까지 올린다
  const pickOnMap = (key: MuscleGroupKey) => {
    setPicked(key)
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    detailRef.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' })
  }

  return (
    <>
      {header}

      <section className={styles.mapCard}>
        <div className={styles.figures}>
          {(['front', 'back'] as const).map((side) => (
            <div key={side} className={styles.figureCol}>
              <div className={styles.sideLabel} aria-hidden="true">
                {side === 'front' ? '앞' : '뒤'}
              </div>
              <BodyMap side={side} muscles={muscles} selected={selectedKey} onSelect={pickOnMap} />
            </div>
          ))}
        </div>

        <ul className={styles.legend} aria-label="피로도 색 안내">
          {LEGEND.map(({ state, label }) => (
            <li key={state}>
              <Swatch state={state} />
              {label}
            </li>
          ))}
        </ul>
      </section>

      <section ref={detailRef} className={styles.detail} aria-live="polite">
        {selected ? (
          <>
            <div className={styles.detailHead}>
              <span className={styles.detailName}>{selected.label}</span>
              <span className={styles.detailState}>
                {selected.live > 0 && selected.recoveredAt ? remainingLabel(selected.recoveredAt, now) : '회복됨'}
              </span>
            </div>
            {/* 남은 피로 — 숫자와 막대. 막대는 그림과 같은 색이다 */}
            <div className={styles.gauge}>
              <span className={styles.gaugeLabel}>피로도</span>
              <span className={styles.gaugeValue}>{selected.live}</span>
              <span className={styles.gaugeUnit}>%</span>
            </div>
            <div
              className={styles.bar}
              role="meter"
              aria-label="피로도"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={selected.live}
            >
              <span className={`${styles.barFill} ${SWATCH_CLASS[selected.state]}`} style={{ width: `${selected.live}%` }} />
            </div>
            <dl className={styles.facts}>
              <div className={styles.fact}>
                <dt>마지막 운동</dt>
                <dd>
                  {selected.trainedAt !== null && !isAhead(selected.trainedAt, now)
                    ? whenLabel(selected.trainedAt, now)
                    : selected.lastTrainedOn !== null && selected.daysSince !== null
                      ? `${formatMonthDay(selected.lastTrainedOn)} · ${agoLabel(selected.daysSince)}`
                      : '계산할 최근 기록이 없어요'}
                </dd>
              </div>
              {selected.live > 0 && (
                <div className={styles.fact}>
                  <dt>최근 {recoveryHours}시간 세트</dt>
                  <dd>{selected.recentSets}세트</dd>
                </div>
              )}
            </dl>
            {note && <div className={styles.detailNote}>{note}</div>}
          </>
        ) : (
          <div className={styles.hint}>그림에서 부위를 누르면 피로도와 마지막 운동을 보여드려요</div>
        )}
      </section>

      {/* 그림의 색을 글로도 적는다. 이름을 누르면 그림에서 누른 것과 같다 */}
      {/* 피로도가 남은 부위 — 많이 남은 순. 그림의 색을 글로도 옮긴 것이고, 줄을 누르면 그림에서 누른 것과 같다.
          위 카드의 막대와 같은 모양·색이라 유리 화면에 어울린다(사용자 선택, 칩과 네모 색 견본 대신) */}
      <section className={styles.tiredCard} aria-label="피로가 남은 부위">
        <div className={styles.tiredTitle}>피로도</div>
        {tired.length > 0 ? (
          <ul className={styles.tiredList}>
            {tired.map((m) => (
              <li key={m.key}>
                <button
                  type="button"
                  className={`${styles.tiredRow} ${m.key === selectedKey ? styles.tiredRowOn : ''}`}
                  aria-pressed={m.key === selectedKey}
                  onClick={() => setPicked(m.key)}
                >
                  <span className={styles.tiredName}>{m.label}</span>
                  <span className={styles.tiredBar} aria-hidden="true">
                    <span className={`${styles.barFill} ${SWATCH_CLASS[m.state]}`} style={{ width: `${m.live}%` }} />
                  </span>
                  <span className={styles.tiredPct}>{m.live}%</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className={styles.namesNone}>피로가 남은 부위가 없어요</div>
        )}
      </section>

      {recoveryHours > 0 && (
        <div className={styles.footnote}>
          마지막으로 운동한 시각에 피로도 100%, {recoveryHours}시간 동안 고르게 줄어 0%가 돼요. 나중에 입력하거나 가져온 기록은
          운동한 날 오후 6시에 한 것으로 보고, 그 전까지는 100%로 둬요. 운동한 날 오전에 가져왔으면 가져온 시각으로 짐작해요.
          루틴은 피로도가 {routineThresholdPct}% 이상인 부위와 같은 날 하는 부위를 함께 빼요
        </div>
      )}
    </>
  )
}
