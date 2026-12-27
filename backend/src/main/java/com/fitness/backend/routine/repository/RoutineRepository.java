package com.fitness.backend.routine.repository;

import com.fitness.backend.routine.domain.Routine;
import jakarta.persistence.LockModeType;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

public interface RoutineRepository extends JpaRepository<Routine, Long> {

    Optional<Routine> findByUserIdAndRoutineDate(Long userId, LocalDate routineDate);

    /** 남의 루틴은 있는지조차 드러내지 않는다 — 조회 단계에서 소유권까지 묶는다 */
    Optional<Routine> findByIdAndUserId(Long id, Long userId);

    /**
     * 항목을 고칠 때(교체·세트·빼기)는 루틴 행을 잠그고 한다. 항목은 바꾼 칸만이 아니라 읽어 둔 값으로 행 전체를 다시 쓴다. 그래서
     * 겹치면 뒤에 저장한 쪽이 앞의 것을 되돌린다 — 교체가 원래 종목으로 돌아가고, 뺀 종목이 돌아온다. "이미 있는 종목인가"를 보고 바꾸는
     * 것도 두 단계라, 두 항목이 함께 같은 종목이 된다. 루틴 하나 단위로 줄을 세운다.
     *
     * <p>먼저 잠근 쪽이 먼저 저장될 뿐이다. 늦게 온 옛 요청은 여기서 알 수 없다 — 누른 순서는 화면이 지킨다(결정 기록 D-41).
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from Routine r where r.id = :id and r.userId = :userId")
    Optional<Routine> findForUpdate(@Param("id") Long id, @Param("userId") Long userId);

    /**
     * 그날 루틴이 없으면 만든다. 이미 있으면 아무것도 하지 않는다.
     *
     * <p>추천 버튼을 두 번 빠르게 눌러도 루틴은 하나다. "있는지 보고 넣기"는 둘 다 "없음"을 보고
     * 넣어 유니크 제약에 걸리고, 그 예외를 잡아도 트랜잭션이 이미 롤백으로 표시돼 500이 된다.
     * 하루 기록 열기·응원과 같은 방식이다.
     *
     * @return 새로 만들었으면 1, 이미 있었으면 0
     */
    @Transactional
    @Modifying
    @Query(value = """
            insert into routines (user_id, routine_date, reference_date, generated_by, llm_attempts,
                                  fallback_reason, comment, comment_by, reason, final_check_passed,
                                  final_check_failures)
            values (:userId, :routineDate, :referenceDate, :generatedBy, :llmAttempts,
                    :fallbackReason, :comment, :commentBy, :reason, :finalCheckPassed, :finalCheckFailures)
            on conflict (user_id, routine_date) do nothing
            """, nativeQuery = true)
    int insertIfAbsent(@Param("userId") Long userId,
                       @Param("routineDate") LocalDate routineDate,
                       @Param("referenceDate") LocalDate referenceDate,
                       @Param("generatedBy") String generatedBy,
                       @Param("llmAttempts") int llmAttempts,
                       @Param("fallbackReason") String fallbackReason,
                       @Param("comment") String comment,
                       @Param("commentBy") String commentBy,
                       @Param("reason") String reason,
                       @Param("finalCheckPassed") boolean finalCheckPassed,
                       @Param("finalCheckFailures") String finalCheckFailures);

    /**
     * 기간 안의 지난 루틴들, 최근 날짜부터. 만족도를 물을지는 서비스가 정한다 — 가장 최근에 운동한
     * 루틴 하나만 보고, 그 루틴에 이미 답했으면 더 오래된 루틴은 묻지 않는다.
     */
    @Query("""
            select r from Routine r
             where r.userId = :userId
               and r.routineDate >= :from
               and r.routineDate < :before
             order by r.routineDate desc
            """)
    List<Routine> findRecent(@Param("userId") Long userId,
                             @Param("from") LocalDate from,
                             @Param("before") LocalDate before);
}
