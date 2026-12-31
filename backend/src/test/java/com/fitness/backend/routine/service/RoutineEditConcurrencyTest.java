package com.fitness.backend.routine.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import com.fitness.backend.routine.domain.RoutineItem;
import com.fitness.backend.routine.repository.RoutineItemRepository;
import com.fitness.backend.routine.web.RoutineDtos.RoutineItemResponse;
import com.fitness.backend.routine.web.RoutineDtos.RoutineResponse;
import com.fitness.backend.routine.web.RoutineDtos.UpdateItemRequest;
import com.fitness.backend.user.repository.UserRepository;
import com.fitness.backend.workout.service.WorkoutService;
import com.fitness.backend.workout.web.WorkoutDtos.CreateSetRequest;
import com.fitness.backend.workout.web.WorkoutDtos.OpenDayRequest;
import java.math.BigDecimal;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 한 루틴을 고치는 두 요청이 겹칠 때(결정 기록 D-41). 여러 번 돌려 우연히 겹치기를 기다리지 않는다 — 시험이 항목 행을 먼저 잡아 두면 첫
 * 요청이 "읽고, 쓰다가" 멈추고, 그사이 둘째를 들여보낸 뒤 놓는다. 루틴 행을 잠그지 않으면 매번 앞의 변경이 사라진다.
 *
 * <p>요청마다 따로 커밋돼야 해서 {@code @Transactional}을 걸지 않고, 만든 사용자를 끝나고 지운다(루틴·기록은 따라 지워진다).
 */
@SpringBootTest
class RoutineEditConcurrencyTest {

    private static final int WAIT_SECONDS = 20;

    @Autowired RoutineService routineService;
    @Autowired RoutineItemRepository itemRepository;
    @Autowired WorkoutService workoutService;
    @Autowired AuthService authService;
    @Autowired UserRepository userRepository;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactions;

    private final ExecutorService pool = Executors.newFixedThreadPool(2);
    private final List<Long> users = new ArrayList<>();

    private Long userId;
    private RoutineResponse routine;
    /** 가슴 두 종목. 기록이 없는 첫날은 밀기 날이고 큰 근육은 두 종목이다 */
    private RoutineItemResponse bench;
    private RoutineItemResponse second;
    /** 둘 다 바꿀 수 있는, 루틴에 없는 가슴 종목 */
    private Long other;

    @BeforeEach
    void setUp() {
        userId = user();
        routine = routineService.createToday(userId).routine();
        bench = routine.items().get(0);
        second = routine.items().get(1);
        assertEquals(bench.muscleGroup(), second.muscleGroup());
        other = routineService.alternatives(userId, routine.id(), bench.id()).get(0).exerciseId();
    }

    @AfterEach
    void cleanUp() {
        pool.shutdownNow();
        userRepository.deleteAllById(users);
    }

    @Test
    @DisplayName("세트를 고치는 사이 교체해도 둘 다 남는다")
    void setsThenSwap() throws Exception {
        List<Object> results = overlap(bench, () -> sets(bench, 5), () -> swap(bench, other));

        assertSaved(results);
        assertEquals(other, stored(bench).getExerciseId());
        assertEquals(5, stored(bench).getPlannedSets());
        // 원래 계획은 수행률의 분모다. 종목과 세트 어느 쪽도 잃지 않는다
        assertEquals(bench.exerciseId(), stored(bench).getOriginalExerciseId());
        assertEquals(bench.plannedSets(), stored(bench).originalPlannedSets());
    }

    @Test
    @DisplayName("교체하는 사이 세트를 고쳐도 원래 종목으로 돌아가지 않는다")
    void swapThenSets() throws Exception {
        assertSaved(overlap(bench, () -> swap(bench, other), () -> sets(bench, 5)));

        assertEquals(other, stored(bench).getExerciseId());
        assertEquals(5, stored(bench).getPlannedSets());
    }

    @Test
    @DisplayName("빼는 사이 세트를 고치거나 교체해도 뺀 종목이 돌아오지 않는다")
    void removedStaysRemoved() throws Exception {
        assertSaved(overlap(bench, () -> remove(bench), () -> sets(bench, 5)));
        assertTrue(stored(bench).isRemoved());

        assertSaved(overlap(second, () -> remove(second), () -> swap(second, other)));
        assertTrue(stored(second).isRemoved());
    }

    @Test
    @DisplayName("세트를 고치는 사이 빼도 고친 세트가 남는다")
    void setsThenRemove() throws Exception {
        assertSaved(overlap(bench, () -> sets(bench, 5), () -> remove(bench)));

        assertTrue(stored(bench).isRemoved());
        assertEquals(5, stored(bench).getPlannedSets());
    }

    @Test
    @DisplayName("두 항목을 함께 같은 종목으로 바꾸면 뒤의 것은 거절된다 — 앞의 것은 그대로 저장된다")
    void sameExerciseOnlyOnce() throws Exception {
        List<Object> results = overlap(bench, () -> swap(bench, other), () -> swap(second, other));

        assertInstanceOf(RoutineResponse.class, results.get(0));
        assertEquals(ErrorCode.VALIDATION_ERROR, assertInstanceOf(ApiException.class, results.get(1)).errorCode());
        assertEquals(other, stored(bench).getExerciseId());
        assertEquals(second.exerciseId(), stored(second).getExerciseId());
    }

    @Test
    @DisplayName("다른 항목을 함께 고쳐도 뒤 요청의 답에는 앞에서 저장한 값이 들어 있다")
    void answerIsWhatIsStored() throws Exception {
        List<Object> results = overlap(bench, () -> sets(bench, 5), () -> sets(second, 7));

        assertSaved(results);
        RoutineResponse last = (RoutineResponse) results.get(1);
        assertEquals(List.of(5, 7), last.items().stream().limit(2).map(RoutineItemResponse::plannedSets).toList());
        assertEquals(5, stored(bench).getPlannedSets());
        assertEquals(7, stored(second).getPlannedSets());
    }

    @Test
    @DisplayName("거절돼도 잠금이 풀리고, 앞서 저장한 것은 남는다")
    void failureLetsGo() throws Exception {
        sets(bench, 5);
        Object refused = attempt(() -> swap(bench, second.exerciseId()));
        assertInstanceOf(ApiException.class, refused);

        pool.submit(() -> sets(bench, 6)).get(WAIT_SECONDS, TimeUnit.SECONDS);
        assertEquals(6, stored(bench).getPlannedSets());
        assertEquals(bench.exerciseId(), stored(bench).getExerciseId());
    }

    @Test
    @DisplayName("다른 사람의 루틴은 기다리지 않는다. 남의 루틴을 고치려 하면 잠금을 기다리지 않고 없다고 한다")
    void othersDoNotWait() {
        Long friend = user();
        RoutineResponse theirs = routineService.createToday(friend).routine();

        transactions.executeWithoutResult(tx -> {
            jdbc.queryForList("select 1 from routines where id = ? for update", routine.id());
            RoutineItemResponse item = theirs.items().get(0);
            Object mine = finish(pool.submit(() -> attempt(() ->
                    routineService.updateItem(friend, theirs.id(), item.id(), change(null, 5)))));
            assertInstanceOf(RoutineResponse.class, mine);
            Object stranger = finish(pool.submit(() -> attempt(() ->
                    routineService.updateItem(friend, routine.id(), bench.id(), change(null, 5)))));
            assertEquals(ErrorCode.RESOURCE_NOT_FOUND,
                    assertInstanceOf(ApiException.class, stranger).errorCode());
        });
        assertEquals(bench.plannedSets(), stored(bench).getPlannedSets());
    }

    @Test
    @DisplayName("체크한 세트는 건드리지 않는다")
    void doneSetsUntouched() throws Exception {
        Long sessionId = workoutService.openDay(userId, new OpenDayRequest(null)).session().id();
        workoutService.addSet(userId, sessionId, new CreateSetRequest(
                UUID.randomUUID(), bench.exerciseId(), new BigDecimal("70.0"), 8, null, false, null, null, null,
                null, null));
        List<Map<String, Object>> before = doneSets(sessionId);
        assertFalse(before.isEmpty());

        assertSaved(overlap(bench, () -> sets(bench, 5), () -> swap(bench, other)));
        assertSaved(overlap(bench, () -> sets(bench, 4), () -> remove(bench)));

        assertEquals(before, doneSets(sessionId));
    }

    // ── 보던 값과 다르면 고치지 않는다(결정 기록 D-43). 아래 요청은 모두 겹치기 전의 루틴을 보고 보낸 것이다

    @Test
    @DisplayName("같은 값을 보고 함께 바꾸면 먼저 온 것만 저장된다 — 뒤의 것은 기다린 뒤의 값과 견준다")
    void staleSetsRefused() throws Exception {
        List<Long> exercise = List.of(bench.exerciseId());
        List<Integer> before = List.of(bench.plannedSets());

        List<Object> results = overlap(bench, () -> sets(bench, 5, exercise, before), () -> sets(bench, 4, exercise, before));

        assertInstanceOf(RoutineResponse.class, results.get(0));
        assertChanged(results.get(1));
        assertEquals(5, stored(bench).getPlannedSets());
        // 5가 저장됐는지 모르고 보낸 것은 두 값을 함께 보내 받는다
        assertSaved(overlap(bench, () -> sets(bench, 6, exercise, List.of(5)),
                () -> sets(bench, 7, exercise, List.of(5, 6))));
        assertEquals(7, stored(bench).getPlannedSets());
    }

    @Test
    @DisplayName("다른 종목으로 바꾸는 사이 원래 종목을 빼면 빼지 않는다. 먼저 뺐으면 바꾸지 않는다")
    void removeOnlyWhatWasSeen() throws Exception {
        List<Object> swapped = overlap(bench, () -> swap(bench, other, List.of(bench.exerciseId())),
                () -> remove(bench, bench.exerciseId()));
        assertInstanceOf(RoutineResponse.class, swapped.get(0));
        assertChanged(swapped.get(1));
        assertEquals(other, stored(bench).getExerciseId());
        assertFalse(stored(bench).isRemoved());

        Long another = routineService.alternatives(userId, routine.id(), second.id()).get(0).exerciseId();
        List<Object> removed = overlap(second, () -> remove(second, second.exerciseId()),
                () -> swap(second, another, List.of(second.exerciseId())));
        assertInstanceOf(RoutineResponse.class, removed.get(0));
        assertChanged(removed.get(1));
        assertTrue(stored(second).isRemoved());
        assertEquals(second.exerciseId(), stored(second).getExerciseId());
    }

    @Test
    @DisplayName("종목이 바뀐 것을 모르고 보낸 세트 수는 새 종목에 저장되지 않는다")
    void setsBelongToTheExercise() throws Exception {
        List<Object> results = overlap(bench, () -> swap(bench, other, List.of(bench.exerciseId())),
                () -> sets(bench, 5, List.of(bench.exerciseId()), List.of(bench.plannedSets())));

        assertInstanceOf(RoutineResponse.class, results.get(0));
        assertChanged(results.get(1));
        assertEquals(bench.plannedSets(), stored(bench).getPlannedSets());
    }

    @Test
    @DisplayName("다른 항목을 고치는 것은 가리지 않는다. 같은 요청이 두 번 와도 둘 다 받는다")
    void unrelatedOrSameAccepted() throws Exception {
        assertSaved(overlap(bench, () -> sets(bench, 5, List.of(bench.exerciseId()), List.of(bench.plannedSets())),
                () -> remove(second, second.exerciseId())));
        assertSaved(overlap(bench, () -> sets(bench, 6, List.of(bench.exerciseId()), List.of(5)),
                () -> sets(bench, 6, List.of(bench.exerciseId()), List.of(5))));
        assertSaved(overlap(bench, () -> remove(bench, bench.exerciseId()), () -> remove(bench, bench.exerciseId())));

        assertEquals(6, stored(bench).getPlannedSets());
        assertTrue(stored(bench).isRemoved() && stored(second).isRemoved());
    }

    @Test
    @DisplayName("거절한 요청은 아무것도 고치지 않고, 잠금을 놓는다")
    void refusalChangesNothing() throws Exception {
        List<Map<String, Object>> before = jdbc.queryForList("select * from routine_items where id = ?", bench.id());

        assertChanged(attempt(() -> sets(bench, 5, List.of(other), List.of(bench.plannedSets()))));
        assertChanged(attempt(() -> remove(bench, other)));

        assertEquals(before, jdbc.queryForList("select * from routine_items where id = ?", bench.id()));
        pool.submit(() -> sets(bench, 5)).get(WAIT_SECONDS, TimeUnit.SECONDS);
        assertEquals(5, stored(bench).getPlannedSets());
    }

    // ── 도우미

    /**
     * 첫 요청이 읽고 나서 쓰는 사이에 둘째를 넣는다. 항목 행을 잡아 두면 첫 요청의 UPDATE가 선다. 둘째는 루틴 행에서 서거나, 다른
     * 항목이면 그대로 끝나기도 한다. 그것까지 보고 놓는다.
     */
    private List<Object> overlap(RoutineItemResponse held, Callable<?> first, Callable<?> then) {
        List<Future<Object>> sent = new ArrayList<>();
        transactions.executeWithoutResult(tx -> {
            jdbc.queryForList("select 1 from routine_items where id = ? for update", held.id());
            sent.add(pool.submit(() -> attempt(first)));
            await(() -> waiting() == 1);
            sent.add(pool.submit(() -> attempt(then)));
            await(() -> waiting() == 2 || sent.get(1).isDone());
        });
        return sent.stream().map(this::finish).toList();
    }

    /** 이 DB에서 잠금을 기다리는 연결 수. {@code pg_locks}는 서버의 모든 DB를 보이고, 행을 기다리는 줄에는 DB가 적혀 있지 않다 */
    private int waiting() {
        return jdbc.queryForObject("""
                select count(distinct pid) from pg_locks
                 where not granted
                   and pid in (select l.pid from pg_locks l join pg_database d on d.oid = l.database
                                where d.datname = current_database())
                """, Integer.class);
    }

    private void await(Callable<Boolean> ready) {
        long until = System.nanoTime() + Duration.ofSeconds(WAIT_SECONDS).toNanos();
        try {
            while (!ready.call()) {
                assertTrue(System.nanoTime() < until, "겹치게 하지 못했다");
                Thread.sleep(10);
            }
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private Object finish(Future<Object> request) {
        try {
            return request.get(WAIT_SECONDS, TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static Object attempt(Callable<?> request) {
        try {
            return request.call();
        } catch (Exception e) {
            return e;
        }
    }

    private static void assertChanged(Object result) {
        assertEquals(ErrorCode.ROUTINE_ITEM_CHANGED, assertInstanceOf(ApiException.class, result).errorCode());
    }

    private static void assertSaved(List<Object> results) {
        assertTrue(results.stream().allMatch(RoutineResponse.class::isInstance), results.toString());
    }

    private RoutineResponse sets(RoutineItemResponse item, int plannedSets) {
        return routineService.updateItem(userId, routine.id(), item.id(), change(null, plannedSets));
    }

    private RoutineResponse swap(RoutineItemResponse item, Long exerciseId) {
        return routineService.updateItem(userId, routine.id(), item.id(), change(exerciseId, null));
    }

    /** 보던 값을 보내지 않는 예전 화면의 요청 */
    private static UpdateItemRequest change(Long exerciseId, Integer plannedSets) {
        return new UpdateItemRequest(exerciseId, plannedSets, null, null);
    }

    /** 보던 종목과 세트 수를 함께 보내는 지금 화면의 요청 */
    private RoutineResponse sets(RoutineItemResponse item, int plannedSets, List<Long> exercises, List<Integer> sets) {
        return routineService.updateItem(userId, routine.id(), item.id(),
                new UpdateItemRequest(null, plannedSets, exercises, sets));
    }

    private RoutineResponse swap(RoutineItemResponse item, Long exerciseId, List<Long> exercises) {
        return routineService.updateItem(userId, routine.id(), item.id(),
                new UpdateItemRequest(exerciseId, null, exercises, null));
    }

    private RoutineResponse remove(RoutineItemResponse item, Long exerciseId) {
        return routineService.removeItem(userId, routine.id(), item.id(), exerciseId);
    }

    private RoutineResponse remove(RoutineItemResponse item) {
        return routineService.removeItem(userId, routine.id(), item.id(), null);
    }

    private RoutineItem stored(RoutineItemResponse item) {
        return itemRepository.findById(item.id()).orElseThrow();
    }

    private List<Map<String, Object>> doneSets(Long sessionId) {
        return jdbc.queryForList("select * from workout_sets where session_id = ? order by id", sessionId);
    }

    private Long user() {
        String email = "r" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        Long id = authService.signUp(email, "hunter2hunter2", "겹침").user().getId();
        users.add(id);
        return id;
    }
}
