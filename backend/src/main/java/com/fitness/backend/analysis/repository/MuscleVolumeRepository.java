package com.fitness.backend.analysis.repository;

import com.fitness.backend.workout.domain.WorkoutSet;
import java.time.LocalDate;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * 볼륨 집계 전용 조회.
 *
 * <p>{@code WorkoutSetRepository}에 얹지 않고 따로 둔다 — 그쪽은 기록 화면이 쓰는
 * CRUD라 성격이 다르고, 분석이 어떤 조건으로 세트를 세는지가 한 파일에 모여 있어야
 * 판정이 틀렸을 때 볼 자리가 분명하다.
 */
public interface MuscleVolumeRepository extends Repository<WorkoutSet, Long> {

    /**
     * 기간 내 본세트를 근육별로 센다.
     *
     * <p>세 가지 조건이 전부 판정의 전제다.
     * <ul>
     *   <li>GTG(회차 0)는 뺀다 — 본 운동이 아니다(결정 기록 D-23)</li>
     *   <li>{@code isWarmup = false} — 워밍업을 세면 볼륨이 부풀어 부족이 최적으로 뒤집힌다</li>
     *   <li>{@code performedOn} 기준 — 저장 시각이 아니다. 어제 운동을 오늘 입력해도 어제로 센다</li>
     *   <li>오늘 체크한 세트도 센다 — 종료가 없으므로 체크한 세트가 곧 한 운동이다</li>
     * </ul>
     *
     * <p>{@code join}을 쓰지 않고 {@code where}로 이은 것은 {@code WorkoutSet}에
     * 연관 매핑이 없어서다. 세트는 {@code exerciseId}를 값으로만 들고 있다.
     */
    @Query("""
            select new com.fitness.backend.analysis.repository.MuscleSetCount(
                       e.primaryMuscle, e.deltRegion, count(w))
              from WorkoutSet w, WorkoutSession s, Exercise e
             where w.sessionId = s.id
               and w.exerciseId = e.id
               and s.userId = :userId
               and w.isWarmup = false
               and w.roundNo <> 0
               and s.performedOn >= :from
               and s.performedOn <= :to
             group by e.primaryMuscle, e.deltRegion
            """)
    List<MuscleSetCount> aggregate(@Param("userId") Long userId,
                                   @Param("from") LocalDate from,
                                   @Param("to") LocalDate to);

    /**
     * 기간 내 본세트를 근육·날짜별로 센다. 회복 지도가 마지막 운동일과 최근 며칠의 세트를 함께
     * 얻는 데 쓴다. 세트 조건은 {@link #aggregate}와 같다.
     */
    @Query("""
            select new com.fitness.backend.analysis.repository.MuscleDaySetCount(
                       e.primaryMuscle, e.deltRegion, s.performedOn, count(w))
              from WorkoutSet w, WorkoutSession s, Exercise e
             where w.sessionId = s.id
               and w.exerciseId = e.id
               and s.userId = :userId
               and w.isWarmup = false
               and w.roundNo <> 0
               and s.performedOn >= :from
               and s.performedOn <= :to
             group by e.primaryMuscle, e.deltRegion, s.performedOn
            """)
    List<MuscleDaySetCount> aggregateByDay(@Param("userId") Long userId,
                                           @Param("from") LocalDate from,
                                           @Param("to") LocalDate to);

    /**
     * 기간 내 본세트 하나하나의 주동근과 날짜·저장 시각. 회복 지도와 루틴이 부위별 마지막 운동 시각을 낸다(결정 기록 D-27).
     * 세트 조건은 {@link #aggregate}와 같다(워밍업·GTG 제외).
     */
    @Query("""
            select new com.fitness.backend.analysis.repository.MuscleSetTime(
                       e.primaryMuscle, e.deltRegion, s.performedOn, w.roundNo, w.recordedAt, w.clientSetId)
              from WorkoutSet w, WorkoutSession s, Exercise e
             where w.sessionId = s.id
               and w.exerciseId = e.id
               and s.userId = :userId
               and w.isWarmup = false
               and w.roundNo <> 0
               and s.performedOn >= :from
               and s.performedOn <= :to
             order by w.recordedAt, w.id
            """)
    List<MuscleSetTime> recentSetTimes(@Param("userId") Long userId,
                                       @Param("from") LocalDate from,
                                       @Param("to") LocalDate to);
}
