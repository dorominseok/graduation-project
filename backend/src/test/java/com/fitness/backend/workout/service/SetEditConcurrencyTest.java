package com.fitness.backend.workout.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import com.fitness.backend.user.repository.UserRepository;
import com.fitness.backend.workout.web.RirInput;
import com.fitness.backend.workout.web.WorkoutDtos.CreateSetRequest;
import com.fitness.backend.workout.web.WorkoutDtos.OpenDayRequest;
import com.fitness.backend.workout.web.WorkoutDtos.SetResponse;
import com.fitness.backend.workout.web.WorkoutDtos.SetSaveResult;
import com.fitness.backend.workout.web.WorkoutDtos.UpdateSetRequest;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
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
 * 같은 세트를 겹쳐 고칠 때(결정 기록 D-44). 하이버네이트는 바꾸지 않은 칸까지 모두 쓰므로, 행을 잠그고 읽지 않으면 나중에 저장하는
 * 요청이 자기가 읽은 옛 값으로 다른 칸을 되돌린다.
 *
 * <p>동시에 보내기만 하면 겹치지 않고 지나갈 수 있다. 그래서 테스트가 세트 행을 쥐고 있다가, 두 요청이 모두 읽었거나 줄을 선 것을
 * 보고 놓는다. 커밋이 갈려야 하므로 테스트에 트랜잭션을 걸지 않는다. 만든 계정은 끝나고 지운다.
 */
@SpringBootTest
class SetEditConcurrencyTest {

    private static final int WAIT_SECONDS = 20;

    @Autowired WorkoutService workoutService;
    @Autowired AuthService authService;
    @Autowired UserRepository userRepository;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactions;
    @Autowired Clock clock;

    private final ExecutorService pool = Executors.newFixedThreadPool(2);
    private final List<Long> users = new ArrayList<>();
    private Long userId;
    private Long sessionId;
    private Long bench;
    private Long pullUp;

    @BeforeEach
    void setUp() {
        userId = user();
        sessionId = openDay(userId);
        bench = idOf("바벨 벤치프레스");
        pullUp = idOf("어시스트 풀업 머신");
    }

    @AfterEach
    void cleanUp() {
        pool.shutdownNow();
        userRepository.deleteAllById(users);
    }

    // ── 서로 다른 칸

    @Test
    @DisplayName("한쪽이 무게·횟수·체중·종류를 고치는 사이 다른 쪽이 RIR을 고쳐도 둘 다 남는다 — 어느 쪽이 먼저 닿아도")
    void differentFieldsBothRemain() throws Exception {
        Change weight = new Change(request().weight(85), "weight_kg", new BigDecimal("85.00"));
        Change reps = new Change(request().reps(9), "reps", 9);
        Change bodyWeight = new Change(request().bodyWeight(72), "body_weight_kg", new BigDecimal("72.00"));
        Change failure = new Change(request().target(12).failed(), "to_failure", true);
        Change warmup = new Change(request().warmup(true), "is_warmup", true);
        Change rir = new Change(request().rir((short) 3), "manual_rir", 3);
        Change noRir = new Change(request().rir(null), "manual_rir", null);

        for (Change other : List.of(weight, reps, bodyWeight, failure, warmup)) {
            for (Change edit : List.of(rir, noRir)) {
                bothRemain(edit, other);
                // 실패·워밍업이 먼저 닿으면 그 뒤의 RIR은 받지 않는 것이 맞다. 아래에서 따로 본다
                if (other != failure && other != warmup) {
                    bothRemain(other, edit);
                }
            }
        }
        bothRemain(new Change(request().target(12), "target_reps", 12), reps);
        bothRemain(reps, new Change(request().target(12), "target_reps", 12));
    }

    @Test
    @DisplayName("실패·워밍업으로 바꾼 뒤에 닿은 RIR은 적어 둔 값을 바꾸지 않고, 응답도 저장된 값이다")
    void rirAfterKindChangeSeesNewKind() throws Exception {
        for (Edit kind : List.of(request().target(12).failed(), request().warmup(true))) {
            SetResponse set = add(userId, sessionId, pullUp, (short) 2);
            List<Object> results = overlap(set.id(), () -> edit(set, kind), () -> edit(set, request().rir((short) 3)));

            SetResponse last = assertInstanceOf(SetResponse.class, results.get(1));
            assertEquals((short) 2, last.manualRir());
            assertEquals(2, row(set.id()).get("manual_rir"));
            assertEquals(kind.isWarmup == null, last.toFailure());
            assertEquals(kind.isWarmup == null ? (short) 0 : null, last.effectiveRir());
        }
    }

    @Test
    @DisplayName("따로 보면 맞지만 합치면 틀린 수정이 겹치면 나중 것을 거절한다 — 목표를 11회로 두기와, 해낸 횟수를 11회로 고치기")
    void validatesAgainstLatest() throws Exception {
        SetResponse set = add(userId, sessionId, bench, null);
        List<Object> results = overlap(set.id(), () -> edit(set, request().target(11)),
                () -> edit(set, request().reps(11).weight(90)));

        assertInstanceOf(SetResponse.class, results.get(0));
        assertEquals(ErrorCode.INVALID_MEASURE_INPUT, codeOf(results.get(1)));
        assertEquals(10, row(set.id()).get("reps"));
        assertEquals(new BigDecimal("60.00"), row(set.id()).get("weight_kg"));
    }

    // ── 지우기

    @Test
    @DisplayName("지우는 사이 닿은 수정은 404이고 세트가 되살아나지 않는다 — 세트 하나를 지우든 카드째 지우든")
    void editAfterDelete() throws Exception {
        for (boolean card : new boolean[] {false, true}) {
            SetResponse kept = add(userId, sessionId, pullUp, (short) 1);
            Map<String, Object> before = row(kept.id());
            SetResponse set = add(userId, sessionId, bench, (short) 2);
            List<Object> results = overlap(set.id(), () -> delete(set, card), () -> edit(set, request().rir((short) 3)));

            assertEquals("지움", results.get(0));
            assertEquals(ErrorCode.RESOURCE_NOT_FOUND, codeOf(results.get(1)));
            assertTrue(rows(set.id()).isEmpty());
            assertEquals(before, row(kept.id()));
        }
    }

    @Test
    @DisplayName("고치는 사이 닿은 지우기는 고친 세트를 지운다")
    void deleteAfterEdit() throws Exception {
        for (boolean card : new boolean[] {false, true}) {
            SetResponse set = add(userId, sessionId, bench, (short) 2);
            List<Object> results = overlap(set.id(), () -> edit(set, request().rir((short) 3)), () -> delete(set, card));

            assertInstanceOf(SetResponse.class, results.get(0));
            assertEquals("지움", results.get(1));
            assertTrue(rows(set.id()).isEmpty());
        }
    }

    @Test
    @DisplayName("체크를 풀었다 다시 한 뒤에 닿은 옛 세트의 수정은 404이고 새 세트를 건드리지 않는다")
    void lateEditAfterRecheck() {
        SetResponse old = add(userId, sessionId, bench, (short) 2);
        delete(old, false);
        SetResponse again = workoutService.addSet(userId, sessionId, create(old.clientSetId(), bench, (short) 4)).set();
        Map<String, Object> before = row(again.id());

        assertEquals(ErrorCode.RESOURCE_NOT_FOUND, codeOf(attempt(() -> edit(old, request().rir((short) 0)))));
        assertEquals(before, row(again.id()));
        assertEquals(4, before.get("manual_rir"));
    }

    // ── 저장

    @Test
    @DisplayName("같은 clientSetId가 겹쳐 오면 먼저 저장한 것 하나만 남고, 둘 다 그 세트를 돌려받는다")
    void duplicateSave() throws Exception {
        UUID clientSetId = UUID.randomUUID();
        List<Object> results = overlap("workout_sessions", sessionId,
                () -> workoutService.addSet(userId, sessionId, create(clientSetId, bench, (short) 2)),
                () -> workoutService.addSet(userId, sessionId, create(clientSetId, bench, null)));

        SetSaveResult first = assertInstanceOf(SetSaveResult.class, results.get(0));
        SetSaveResult second = assertInstanceOf(SetSaveResult.class, results.get(1));
        assertTrue(first.created() && !second.created());
        assertEquals((short) 2, second.set().manualRir());
        assertEquals(first.set().id(), second.set().id());
        assertEquals(1, jdbc.queryForObject("select count(*) from workout_sets where session_id = ?", Integer.class,
                sessionId));
    }

    // ── 기다리는 범위

    @Test
    @DisplayName("세트 하나를 쥐고 있어도 같은 날의 다른 세트, 새 세트, 다른 사람의 세트는 기다리지 않는다")
    void onlyThatSetWaits() throws Exception {
        SetResponse held = add(userId, sessionId, bench, null);
        SetResponse sibling = add(userId, sessionId, bench, null);
        Long friend = user();
        Long friendSession = openDay(friend);
        SetResponse theirs = add(friend, friendSession, bench, null);

        transactions.executeWithoutResult(tx -> {
            jdbc.queryForList("select 1 from workout_sets where id = ? for update", held.id());
            Future<Object> waiting = pool.submit(() -> attempt(() -> edit(held, request().rir((short) 3))));
            await(() -> waiting() == 1);
            assertInstanceOf(SetResponse.class, finish(pool.submit(() -> attempt(() -> edit(sibling, request().rir((short) 1))))));
            assertInstanceOf(SetSaveResult.class, finish(pool.submit(() -> attempt(() ->
                    workoutService.addSet(userId, sessionId, create(UUID.randomUUID(), bench, (short) 1))))));
            assertInstanceOf(SetResponse.class, finish(pool.submit(() -> attempt(() ->
                    workoutService.updateSet(friend, friendSession, theirs.id(), request().rir((short) 1).build())))));
            assertTrue(!waiting.isDone() && waiting() == 1);
        });
        await(() -> waiting() == 0);
    }

    @Test
    @DisplayName("거절한 수정은 아무것도 바꾸지 않고 행을 놓는다 — 이어서 고칠 수 있다")
    void refusalReleases() throws Exception {
        SetResponse set = add(userId, sessionId, bench, (short) 2);
        Map<String, Object> before = row(set.id());

        assertEquals(ErrorCode.INVALID_MEASURE_INPUT,
                codeOf(attempt(() -> edit(set, request().weight(90).rir((short) 1).failed()))));

        assertEquals(before, row(set.id()));
        Object next = pool.submit(() -> attempt(() -> edit(set, request().rir((short) 1)))).get(WAIT_SECONDS, TimeUnit.SECONDS);
        assertEquals((short) 1, assertInstanceOf(SetResponse.class, next).manualRir());
    }

    // ── 도우미

    /** 요청 하나와 그것이 바꾸는 칸 */
    private record Change(Edit edit, String column, Object value) {
    }

    private void bothRemain(Change first, Change then) throws Exception {
        SetResponse set = add(userId, sessionId, pullUp, (short) 2);
        List<Object> results = overlap(set.id(), () -> edit(set, first.edit()), () -> edit(set, then.edit()));

        String order = first.column() + " → " + then.column();
        assertTrue(results.stream().allMatch(SetResponse.class::isInstance), order + " " + results);
        assertEquals(first.value(), row(set.id()).get(first.column()), order);
        assertEquals(then.value(), row(set.id()).get(then.column()), order);
    }

    private List<Object> overlap(Long setId, Callable<?> first, Callable<?> then) {
        return overlap("workout_sets", setId, first, then);
    }

    /** 행을 쥔 채 첫째를 보내 세우고, 그 뒤에 둘째까지 세운 다음 놓는다. 먼저 선 것이 먼저 끝난다 */
    private List<Object> overlap(String table, Long id, Callable<?> first, Callable<?> then) {
        List<Future<Object>> sent = new ArrayList<>();
        transactions.executeWithoutResult(tx -> {
            jdbc.queryForList("select 1 from " + table + " where id = ? for update", id);
            sent.add(pool.submit(() -> attempt(first)));
            await(() -> waiting() == 1);
            sent.add(pool.submit(() -> attempt(then)));
            await(() -> waiting() == 2);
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

    private static ErrorCode codeOf(Object result) {
        return assertInstanceOf(ApiException.class, result).errorCode();
    }

    private SetResponse edit(SetResponse set, Edit edit) {
        return workoutService.updateSet(userId, sessionId, set.id(), edit.build());
    }

    private String delete(SetResponse set, boolean card) {
        if (card) {
            workoutService.deleteExercise(userId, sessionId, set.exerciseId(), set.round());
        } else {
            workoutService.deleteSet(userId, sessionId, set.id());
        }
        return "지움";
    }

    private SetResponse add(Long user, Long session, Long exerciseId, Short manualRir) {
        return workoutService.addSet(user, session, create(UUID.randomUUID(), exerciseId, manualRir)).set();
    }

    private static CreateSetRequest create(UUID clientSetId, Long exerciseId, Short manualRir) {
        return new CreateSetRequest(clientSetId, exerciseId, new BigDecimal("60"), 10, null, false, null, null, null,
                new RirInput(manualRir), null);
    }

    private static Edit request() {
        return new Edit();
    }

    /** 보낼 칸만 채우는 수정 요청 */
    private static final class Edit {
        private BigDecimal weightKg;
        private Integer reps;
        private Boolean isWarmup;
        private Integer targetReps;
        private BigDecimal bodyWeightKg;
        private RirInput manualRir;
        private Boolean toFailure;

        Edit weight(int value) {
            weightKg = BigDecimal.valueOf(value);
            return this;
        }

        Edit reps(int value) {
            reps = value;
            return this;
        }

        Edit warmup(boolean value) {
            isWarmup = value;
            return this;
        }

        Edit target(int value) {
            targetReps = value;
            return this;
        }

        Edit bodyWeight(int value) {
            bodyWeightKg = BigDecimal.valueOf(value);
            return this;
        }

        Edit rir(Short value) {
            manualRir = new RirInput(value);
            return this;
        }

        Edit failed() {
            toFailure = true;
            return this;
        }

        UpdateSetRequest build() {
            return new UpdateSetRequest(weightKg, reps, null, isWarmup, targetReps, bodyWeightKg, manualRir, toFailure);
        }
    }

    private Map<String, Object> row(Long setId) {
        return jdbc.queryForMap("select * from workout_sets where id = ?", setId);
    }

    private List<Map<String, Object>> rows(Long setId) {
        return jdbc.queryForList("select * from workout_sets where id = ?", setId);
    }

    private Long openDay(Long user) {
        return workoutService.openDay(user, new OpenDayRequest(LocalDate.now(clock).minusDays(1))).session().id();
    }

    private Long idOf(String name) {
        return jdbc.queryForObject("select id from exercises where owner_id is null and name_ko = ?", Long.class, name);
    }

    private Long user() {
        String email = "e" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        Long id = authService.signUp(email, "hunter2hunter2", "겹침").user().getId();
        users.add(id);
        return id;
    }
}
