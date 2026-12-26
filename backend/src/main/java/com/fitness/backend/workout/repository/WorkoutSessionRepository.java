package com.fitness.backend.workout.repository;

import com.fitness.backend.workout.domain.WorkoutSession;
import jakarta.persistence.LockModeType;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

/**
 * 하루 기록.
 *
 * <p>기록 화면을 열고 아무것도 체크하지 않거나 세트를 다 지우면 세트 0개인 기록이 남는데, 어디에서도 운동한 날로
 * 세지 않는다. 그래서 여러 날을 읽는 쿼리는 세트가 있는지를 함께 본다.
 *
 * <p><b>운동한 날의 기준은 셋이고, 일부러 다르다</b>(결정 기록 D-23·D-35·D-36). 하나로 맞추지 않는다.
 * <ul>
 *   <li><b>세트가 하나라도 있는 날</b> — GTG·워밍업만 한 날도. 목록·홈 횟수·캘린더·그룹({@link #search}·{@link #findRecorded}).
 *       무엇이든 기록했으면 보여 준다.</li>
 *   <li><b>일반 운동을 기록한 날</b> — GTG가 아닌 회차에 세트가 있는 날. 워밍업만 한 날은 들어가고 GTG만 한 날은 빠진다.
 *       리마인더와 그 기본 요일({@link #countRecordedDays}·{@link #findRecordedDays}). 워밍업만 했어도 운동하러 온 날이라
 *       "운동하는 날이에요"라고 다시 알리지 않는다.</li>
 *   <li><b>본세트를 한 날</b> — GTG가 아닌 회차에 워밍업이 아닌 세트가 있는 날. 분석 신뢰도·평균의 시작일·주당 일수·
 *       루틴 신뢰도({@link #countWorkingSetDays}·{@link #findFirstWorkingSetOn}). 부위별 세트가 본세트만 세므로, 날도 본세트를
 *       한 날만 표본이다. 부위는 가리지 않는다 — 판정하지 않는 종아리만 한 날도 센다.</li>
 * </ul>
 * 부위별 세트·회복은 날이 아니라 세트를 세고, 워밍업과 GTG를 모두 뺀다(분석 쪽 저장소) — 본세트를 한 날과 조건이 같다.
 */
public interface WorkoutSessionRepository extends JpaRepository<WorkoutSession, Long> {

    /**
     * 소유권까지 한 번에 본다. {@code findById} 후 {@code userId}를 비교하면
     * 남의 기록이 존재하는지가 404와 403으로 갈려 드러나므로, 조회 단계에서 묶는다.
     */
    Optional<WorkoutSession> findByIdAndUserId(Long id, Long userId);

    /** 그날의 기록. 하루에 하나뿐이다 */
    Optional<WorkoutSession> findByUserIdAndPerformedOn(Long userId, LocalDate performedOn);

    /**
     * 세트를 넣을 때는 그날 기록 행을 잠그고 한다. 세트 번호는 "가장 큰 번호를 읽고 1을 더해 넣기"라, 둘이 동시에
     * 하면 같은 번호가 나온다. 하루 기록 하나 단위로 줄을 세운다 — 같은 사람의 같은 날끼리만 기다린다.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from WorkoutSession s where s.id = :id and s.userId = :userId")
    Optional<WorkoutSession> findForUpdate(@Param("id") Long id, @Param("userId") Long userId);

    /** 가져오기용. 일지를 어디에 놓을지는 그날 세트를 읽고 정하므로, 읽기 전에 잠근다 */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from WorkoutSession s where s.userId = :userId and s.performedOn = :performedOn")
    Optional<WorkoutSession> findDayForUpdate(@Param("userId") Long userId,
                                              @Param("performedOn") LocalDate performedOn);

    boolean existsByUserIdAndPerformedOn(Long userId, LocalDate performedOn);

    /**
     * 그날 기록이 없으면 만든다. 이미 있으면 아무것도 하지 않는다.
     *
     * <p>"있는지 보고 넣기"를 하면 기록 화면을 두 번 빠르게 열 때 둘 다 "없음"을 보고 넣어
     * 유니크 제약에 걸린다. 그 예외를 잡아도 트랜잭션이 이미 롤백으로 표시돼 500이 되므로
     * 충돌은 DB가 조용히 넘기게 한다(응원과 같은 방식).
     *
     * @return 새로 만들었으면 1, 이미 있었으면 0
     */
    @Transactional
    @Modifying
    @Query(value = """
            insert into workout_sessions (user_id, performed_on)
            values (:userId, :performedOn)
            on conflict (user_id, performed_on) do nothing
            """, nativeQuery = true)
    int insertIfAbsent(@Param("userId") Long userId, @Param("performedOn") LocalDate performedOn);

    /**
     * 탈퇴 때 그 사람의 하루 기록을 먼저 지운다(세트는 연쇄 삭제). {@code users}를 지우면 원래 함께 지워지지만,
     * 내 종목이 있으면 순서가 문제다 — PostgreSQL은 연쇄 삭제를 단계마다 검사해서, {@code users → exercises}가
     * {@code users → workout_sessions → workout_sets}보다 먼저 검사되면 아직 남은 세트가 종목 외래키에 걸린다
     * (「내종목_설계서」 4장).
     */
    @Modifying(flushAutomatically = true)
    @Query(value = "delete from workout_sessions where user_id = :userId", nativeQuery = true)
    int deleteAllOfUser(@Param("userId") Long userId);

    /**
     * 여러 사람의 기간 내 세트가 있는 날 — 캘린더와 그룹 활동. GTG만 한 날도 준다. 그룹 멤버마다 조회하면 멤버 수만큼
     * 쿼리가 나가므로 한 번에 읽어 메모리에서 사람별로 묶는다. 일주일 치라 많아야 수십 건이다.
     */
    @Query("""
            select s from WorkoutSession s
             where s.userId in :userIds
               and s.performedOn >= :from
               and s.performedOn <= :to
               and exists (select 1 from WorkoutSet w where w.sessionId = s.id)
            """)
    List<WorkoutSession> findRecorded(@Param("userIds") Collection<Long> userIds,
                                      @Param("from") LocalDate from,
                                      @Param("to") LocalDate to);

    /**
     * 히스토리 목록(홈의 이번 주 횟수도 이걸로 센다). 세트가 있는 날만 준다 — GTG만 한 날도.
     *
     * <p>{@code exerciseId}는 <b>날 단위 필터</b>다 — 그 종목의 세트가 하나라도 있는
     * 날을 고를 뿐, 응답에서 다른 종목의 세트를 빼지 않는다. {@code null}이면 조건을 걸지 않는다.
     */
    @Query("""
            select s from WorkoutSession s
            where s.userId = :userId
              and s.performedOn >= :from
              and s.performedOn <= :to
              and exists (select 1 from WorkoutSet w
                          where w.sessionId = s.id
                            and (:exerciseId is null or w.exerciseId = :exerciseId))
            """)
    Page<WorkoutSession> search(@Param("userId") Long userId,
                                @Param("from") LocalDate from,
                                @Param("to") LocalDate to,
                                @Param("exerciseId") Long exerciseId,
                                Pageable pageable);

    /**
     * 그 종목을 마지막으로 수행한 날. {@code before} 전날까지에서 찾는다.
     *
     * <p>오늘을 빼는 것은 프리필이 "지난번에 한 것"을 채우는 기능이기 때문이다. 하루 기록에는
     * 오늘 앞서 한 세트도 들어 있어서, 빼지 않으면 오늘 기록이 "직전 수행"으로 올라온다.
     *
     * <p>정렬이 {@code performedOn}인 것은 사후 입력 때문이다 — 어제 운동을 오늘 입력하면 저장
     * 시각이 가장 최근이 되므로, 저장 시각으로 정렬하면 오늘 입력한 과거 기록이 올라온다.
     *
     * <p>{@code gtg}면 그 종목을 GTG(회차 0)로 한 날, 아니면 일반 회차로 한 날에서 찾는다(결정 기록 D-23).
     */
    @Query("""
            select s from WorkoutSession s
            where s.userId = :userId
              and s.performedOn < :before
              and exists (select 1 from WorkoutSet w
                          where w.sessionId = s.id and w.exerciseId = :exerciseId
                            and ((:gtg = true and w.roundNo = 0) or (:gtg = false and w.roundNo <> 0)))
            order by s.performedOn desc
            """)
    List<WorkoutSession> findLastPerformed(@Param("userId") Long userId,
                                           @Param("exerciseId") Long exerciseId,
                                           @Param("before") LocalDate before,
                                           @Param("gtg") boolean gtg,
                                           Pageable pageable);

    /** 그 종목의 세트가 있는 날. 오늘 포함, 운동 날짜 최신순 */
    @Query("""
            select s from WorkoutSession s
            where s.userId = :userId
              and exists (select 1 from WorkoutSet w
                          where w.sessionId = s.id and w.exerciseId = :exerciseId)
            order by s.performedOn desc
            """)
    Page<WorkoutSession> findPerformed(@Param("userId") Long userId,
                                       @Param("exerciseId") Long exerciseId,
                                       Pageable pageable);

    /**
     * 일반 운동을 기록한 날 수 — 리마인더를 보낼지. 워밍업만 한 날은 세고 GTG만 한 날은 세지 않는다(결정 기록 D-23·D-35).
     *
     * <p>분석은 {@link #countWorkingSetDays}를 쓴다. 여기에 워밍업 조건을 더하면 워밍업만 하고 온 날 저녁에도
     * 리마인더가 간다.
     */
    @Query("""
            select count(s) from WorkoutSession s
             where s.userId = :userId
               and s.performedOn >= :from
               and s.performedOn <= :to
               and exists (select 1 from WorkoutSet w where w.sessionId = s.id and w.roundNo <> 0)
            """)
    int countRecordedDays(@Param("userId") Long userId,
                          @Param("from") LocalDate from,
                          @Param("to") LocalDate to);

    /** 기간 안에 일반 운동을 기록한 날들 — 리마인더의 기본 요일(자주 운동한 요일)을 고를 때 쓴다. 기준은 {@link #countRecordedDays}와 같다 */
    @Query("""
            select s.performedOn from WorkoutSession s
             where s.userId = :userId
               and s.performedOn >= :from
               and s.performedOn <= :to
               and exists (select 1 from WorkoutSet w where w.sessionId = s.id and w.roundNo <> 0)
            """)
    List<LocalDate> findRecordedDays(@Param("userId") Long userId,
                                     @Param("from") LocalDate from,
                                     @Param("to") LocalDate to);

    /**
     * 본세트를 한 날 수 — 판정 신뢰도({@code confidence})·주당 일수·루틴 신뢰도(결정 기록 D-36).
     *
     * <p>세트가 아니라 <b>날</b>을 센다. 같은 기간에 세트 40개가 쌓였어도 그게
     * 이틀에서 나왔다면 주당 평균이라는 말 자체가 성립하지 않는다.
     *
     * <p>본세트는 부위별 세트({@code MuscleVolumeRepository})와 같은 조건이다 — GTG가 아닌 회차의, 워밍업이 아닌 세트.
     * 실패 세트도 본세트다. 두 조건이 어긋나면 셀 세트가 없는 날이 판정의 표본이 된다.
     */
    @Query("""
            select count(s) from WorkoutSession s
             where s.userId = :userId
               and s.performedOn >= :from
               and s.performedOn <= :to
               and exists (select 1 from WorkoutSet w
                            where w.sessionId = s.id and w.roundNo <> 0 and w.isWarmup = false)
            """)
    int countWorkingSetDays(@Param("userId") Long userId,
                            @Param("from") LocalDate from,
                            @Param("to") LocalDate to);

    /**
     * 기준일 이전(포함)에 본세트를 처음 한 날. 주당 평균의 분모를 정한다. 본세트의 조건은 {@link #countWorkingSetDays}와 같다.
     *
     * <p>집계 구간(28일) 안이 아니라 <b>전체 기록</b>에서 찾는다. 두 달 전에 시작한
     * 사람이 최근 28일 중 앞 2주를 쉬었다면, 그 2주도 평균에 들어가야 맞다 —
     * 구간 안의 첫 본세트로 자르면 쉰 기간이 지워진다.
     */
    @Query("""
            select min(s.performedOn) from WorkoutSession s
             where s.userId = :userId
               and s.performedOn <= :to
               and exists (select 1 from WorkoutSet w
                            where w.sessionId = s.id and w.roundNo <> 0 and w.isWarmup = false)
            """)
    LocalDate findFirstWorkingSetOn(@Param("userId") Long userId, @Param("to") LocalDate to);
}
