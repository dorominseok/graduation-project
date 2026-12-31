package com.fitness.backend.user.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.user.repository.UserRepository;
import com.fitness.backend.user.web.UserDtos.UpdateMeRequest;
import java.math.BigDecimal;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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
 * 한 계정을 두 기기에서 겹쳐 고칠 때(결정 기록 D-48). 하이버네이트는 바꾸지 않은 칸까지 모두 쓰는 것이 기본이라, 그대로면 나중에
 * 저장하는 요청이 자기가 읽은 옛값으로 먼저 바꾼 설정이나 비밀번호를 되돌린다.
 *
 * <p>테스트가 사용자 행을 쥐고 있다가, 두 요청이 모두 옛값을 읽고 쓰려고 줄을 선 것을 보고 놓는다. 커밋이 갈려야 하므로 테스트에
 * 트랜잭션을 걸지 않는다. 만든 계정은 끝나고 지운다.
 */
@SpringBootTest
class UserSettingsConcurrencyTest {

    private static final int WAIT_SECONDS = 20;
    private static final String PASSWORD = "hunter2hunter2";

    @Autowired UserService userService;
    @Autowired AuthService authService;
    @Autowired UserRepository userRepository;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactions;

    private final ExecutorService pool = Executors.newFixedThreadPool(2);
    private String email;
    private Long userId;

    @BeforeEach
    void setUp() {
        email = "c" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        userId = authService.signUp(email, PASSWORD, "겹침").user().getId();
    }

    @AfterEach
    void cleanUp() {
        pool.shutdownNow();
        userRepository.deleteById(userId);
    }

    @Test
    @DisplayName("한 기기가 RIR 설정 하나를 바꾸는 사이 다른 기기가 다른 설정이나 닉네임·몸무게를 바꿔도 둘 다 남는다")
    void differentSettingsBothRemain() {
        Runnable quickOff = () -> userService.update(userId, new UpdateMeRequest(null, null, false, null));
        Runnable referenceOn = () -> userService.update(userId, new UpdateMeRequest(null, null, null, true));
        Runnable nickname = () -> userService.update(userId, new UpdateMeRequest("바꿈", null, null, null));
        Runnable weight = () -> userService.update(userId, new UpdateMeRequest(null, new BigDecimal("72.5"), null, null));

        for (List<Runnable> both : List.of(List.of(quickOff, referenceOn), List.of(referenceOn, quickOff))) {
            overlap(both);
            assertEquals(false, row().get("rir_quick_input"));
            assertEquals(true, row().get("rir_last_reference"));
            userService.update(userId, new UpdateMeRequest(null, null, true, false));
        }
        for (List<Runnable> both : List.of(List.of(quickOff, nickname), List.of(nickname, quickOff))) {
            overlap(both);
            assertEquals(false, row().get("rir_quick_input"));
            assertEquals("바꿈", row().get("nickname"));
            userService.update(userId, new UpdateMeRequest("겹침", null, true, null));
        }
        overlap(List.of(weight, referenceOn));
        assertEquals(new BigDecimal("72.50"), row().get("body_weight_kg"));
        assertEquals(true, row().get("rir_last_reference"));
    }

    @Test
    @DisplayName("설정을 바꾸는 사이 바꾼 비밀번호는 되돌아가지 않는다 — 어느 쪽이 먼저 닿아도")
    void passwordChangeSurvives() {
        Runnable quickOff = () -> userService.update(userId, new UpdateMeRequest(null, null, false, null));
        overlap(List.of(() -> userService.changePassword(userId, PASSWORD, "changed-1-pw"), quickOff));
        authService.login(email, "changed-1-pw");
        assertEquals(false, row().get("rir_quick_input"));

        Runnable referenceOn = () -> userService.update(userId, new UpdateMeRequest(null, null, null, true));
        overlap(List.of(referenceOn, () -> userService.changePassword(userId, "changed-1-pw", "changed-2-pw")));
        authService.login(email, "changed-2-pw");
        assertEquals(true, row().get("rir_last_reference"));
    }

    // ── 도우미

    /** 행을 쥔 채 첫째를 보내 세우고, 그 뒤에 둘째까지 세운 다음 놓는다. 먼저 선 것이 먼저 끝난다 */
    private void overlap(List<Runnable> requests) {
        List<Future<?>> sent = new ArrayList<>();
        transactions.executeWithoutResult(tx -> {
            jdbc.queryForList("select 1 from users where id = ? for update", userId);
            for (Runnable request : requests) {
                sent.add(pool.submit(request));
                awaitWaiting(sent.size());
            }
        });
        for (Future<?> request : sent) {
            try {
                request.get(WAIT_SECONDS, TimeUnit.SECONDS);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }
    }

    /** 이 DB에서 잠금을 기다리는 연결이 {@code count}개가 될 때까지 기다린다 */
    private void awaitWaiting(int count) {
        long until = System.nanoTime() + Duration.ofSeconds(WAIT_SECONDS).toNanos();
        while (waiting() != count) {
            assertTrue(System.nanoTime() < until, "겹치게 하지 못했다");
            try {
                Thread.sleep(10);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    private int waiting() {
        return jdbc.queryForObject("""
                select count(distinct pid) from pg_locks
                 where not granted
                   and pid in (select l.pid from pg_locks l join pg_database d on d.oid = l.database
                                where d.datname = current_database())
                """, Integer.class);
    }

    private Map<String, Object> row() {
        return jdbc.queryForMap("select * from users where id = ?", userId);
    }
}
