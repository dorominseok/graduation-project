import type { ExerciseHistoryDay, MeasureType } from '../../api'
import { formatDayLabel } from '../../app/dates'
import { groupByRound, loneRoundLabel, roundLabel } from './rounds'
import { SetGrid } from './SetGrid'
import { workingCount } from './setFormat'
import styles from './exerciseDay.module.css'

/**
 * 종목 기록의 하루 — 날짜와 그날 세트 칸. 종목 상세의 최근 기록과 종목 기록 페이지가 같이 쓴다.
 *
 * <p>하루에 여러 회차로 했으면 운동 일지처럼 회차마다 나누고 세트 번호도 회차마다 1부터 매긴다(결정 기록 D-34). 회차가 하나면
 * 나누지 않고, 그 하나가 1회차가 아니면(2회차, GTG) 날짜 옆에 적는다. 내 기록이라 RIR도 보인다.
 */
export function ExerciseDayCard({ day, measureType }: { day: ExerciseHistoryDay; measureType: MeasureType }) {
  const rounds = groupByRound(day.sets)
  const lone = loneRoundLabel(rounds)
  return (
    <div className={styles.day}>
      <div className={styles.head}>
        <span className={styles.date}>
          {formatDayLabel(day.performedOn)}
          {lone && ` · ${lone}`}
        </span>
        <span className={styles.count}>{workingCount(day.sets)}세트</span>
      </div>
      {rounds.map(({ round, sets }) => (
        <div key={round} className={styles.round}>
          {rounds.length > 1 && <div className={styles.roundHead}>{roundLabel(round)}</div>}
          <SetGrid measureType={measureType} sets={sets} showRir />
        </div>
      ))}
    </div>
  )
}
