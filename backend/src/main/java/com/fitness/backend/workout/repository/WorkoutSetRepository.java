package com.fitness.backend.workout.repository;

import com.fitness.backend.workout.domain.WorkoutSet;
import jakarta.persistence.LockModeType;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WorkoutSetRepository extends JpaRepository<WorkoutSet, Long> {

    /** 정렬 기준은 저장 시각이다 — {@code setNo}는 구멍이 날 수 있어 순서를 못 맡긴다. 시각이 같으면 id 순 */
    List<WorkoutSet> findBySessionIdOrderByRecordedAtAscIdAsc(Long sessionId);

    /** 멱등 처리. 이미 있으면 저장하지 않고 이 세트를 그대로 돌려준다 */
    Optional<WorkoutSet> findBySessionIdAndClientSetId(Long sessionId, UUID clientSetId);

    /**
     * 세트를 넣는다. 같은 {@code (session_id, client_set_id)}가 이미 있으면 아무것도 하지 않는다.
     *
     * <p>엔티티를 저장하고 유니크 충돌 예외를 잡는 방식은 쓸 수 없다 — 충돌이 난 트랜잭션에서는
     * 먼저 저장된 세트를 다시 읽지 못해 500이 된다. 충돌은 DB가 조용히 넘기게 한다
     * ({@code WorkoutSessionRepository#insertIfAbsent}와 같은 방식).
     *
     * @return 새로 넣었으면 1, 같은 키가 이미 있었으면 0
     */
    @Modifying
    @Query(value = """
            insert into workout_sets (session_id, exercise_id, round_no, set_no, weight_kg, reps, duration_sec,
                                      is_warmup, target_reps, body_weight_kg, manual_rir, to_failure, recorded_at,
                                      client_set_id)
            values (:sessionId, :exerciseId, :roundNo, :setNo, cast(:weightKg as numeric), cast(:reps as smallint),
                    cast(:durationSec as integer), :isWarmup, cast(:targetReps as smallint),
                    cast(:bodyWeightKg as numeric), cast(:manualRir as smallint), :toFailure, :recordedAt,
                    :clientSetId)
            on conflict (session_id, client_set_id) do nothing
            """, nativeQuery = true)
    int insertIfAbsent(@Param("sessionId") Long sessionId,
                       @Param("exerciseId") Long exerciseId,
                       @Param("roundNo") short roundNo,
                       @Param("setNo") short setNo,
                       @Param("weightKg") BigDecimal weightKg,
                       @Param("reps") Short reps,
                       @Param("durationSec") Integer durationSec,
                       @Param("isWarmup") boolean isWarmup,
                       @Param("targetReps") Short targetReps,
                       @Param("bodyWeightKg") BigDecimal bodyWeightKg,
                       @Param("manualRir") Short manualRir,
                       @Param("toFailure") boolean toFailure,
                       @Param("recordedAt") OffsetDateTime recordedAt,
                       @Param("clientSetId") UUID clientSetId);

    /**
     * {@code setNo} 자동 부여용. 같은 카드(종목, 회차)에서 가장 큰 번호이고, 여기에 1을 더한 것이 다음 번호다.
     *
     * <p>세트 수로 세면 중간 세트를 지운 뒤 이미 있는 번호가 다시 나온다(1·2·3·4에서 2를 지우면 다음이 또 4).
     */
    @Query("""
            select coalesce(max(w.setNo), 0) from WorkoutSet w
             where w.sessionId = :sessionId and w.exerciseId = :exerciseId and w.roundNo = :roundNo
            """)
    int findMaxSetNo(@Param("sessionId") Long sessionId,
                     @Param("exerciseId") Long exerciseId,
                     @Param("roundNo") short roundNo);

    Optional<WorkoutSet> findByIdAndSessionId(Long id, Long sessionId);

    /**
     * 세트를 고칠 때는 그 행을 잠그고 읽는다. 저장하면 바꾸지 않은 칸까지 모두 쓰므로, 그냥 읽으면 겹친 두 요청이 서로 다른 칸을
     * 고쳐도 나중 것이 옛 값으로 되돌린다 — 무게를 고치는 사이에 적은 RIR이 사라진다(결정 기록 D-44).
     *
     * <p>같은 세트를 고치는 요청끼리만 기다린다. <b>같은 칸</b>을 두 기기에서 고치면 나중에 처리된 값이 남는데, 그것은 막지 않는다.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select w from WorkoutSet w where w.id = :id and w.sessionId = :sessionId")
    Optional<WorkoutSet> findForUpdate(@Param("id") Long id, @Param("sessionId") Long sessionId);

    int countBySessionId(Long sessionId);

    /** 히스토리 목록의 세트 수·종목 목록을 한 번에 채운다. 세션마다 조회하면 N+1이다 */
    List<WorkoutSet> findBySessionIdInOrderByRecordedAtAscIdAsc(List<Long> sessionIds);

    /** 직전 수행 기록. 회차 안의 수행 순서는 상세와 같이 저장 시각 순이다 — {@code setNo}에 맡기지 않는다 */
    List<WorkoutSet> findBySessionIdAndExerciseIdOrderByRoundNoAscRecordedAtAscIdAsc(Long sessionId, Long exerciseId);

    List<WorkoutSet> findBySessionIdInAndExerciseIdOrderByRoundNoAscRecordedAtAscIdAsc(List<Long> sessionIds, Long exerciseId);

    /** 카드 단위 삭제. 그 회차의 그 종목 세트를 한 번에 지운다 */
    int deleteBySessionIdAndExerciseIdAndRoundNo(Long sessionId, Long exerciseId, short roundNo);
}
