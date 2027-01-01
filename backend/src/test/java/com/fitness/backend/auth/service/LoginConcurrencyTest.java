package com.fitness.backend.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;

import com.fitness.backend.auth.jwt.JwtProvider;
import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import com.fitness.backend.user.service.UserService;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 한 사람의 로그인을 잇고 끝내는 요청이 겹칠 때(결정 기록 D-56). 어느 쪽이 먼저 닿아도 이어져야 할 로그인은 이어지고, 끝낸 로그인은
 * 끝나 있어야 한다.
 *
 * <p>테스트가 사용자 행을 쥐고 있다가, 요청들이 줄을 선 것을 보고 놓는다. 커밋이 갈려야 하므로 테스트에 트랜잭션을 걸지 않는다. 만든
 * 계정은 끝나고 지운다.
 */
@SpringBootTest
class LoginConcurrencyTest {

    private static final int WAIT_SECONDS = 20;
    private static final String PASSWORD = "hunter2hunter2";

    @Autowired AuthService authService;
    @Autowired UserService userService;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactions;
    @MockitoSpyBean JwtProvider jwtProvider;
    @MockitoSpyBean PasswordEncoder passwordEncoder;

    private final ExecutorService pool = Executors.newFixedThreadPool(8);
    private String email;
    private Long userId;
    private String token;

    @BeforeEach
    void setUp() {
        email = "c" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        AuthService.AuthResult signedUp = authService.signUp(email, PASSWORD, "겹침");
        userId = signedUp.user().getId();
        token = signedUp.tokens().refreshTokenRaw();
    }

    @AfterEach
    void cleanUp() {
        pool.shutdownNow();
        jdbc.update("delete from users where id = ?", userId);
    }

    @Test
    @DisplayName("같은 토큰 여섯이 함께 오면 모두 이어지고, 그 뒤 하나가 쓰이면 살아 있는 것은 하나다")
    void sameTokenAtOnce() throws Exception {
        List<Future<String>> sent = overlap(List.of(refresh(token), refresh(token), refresh(token),
                refresh(token), refresh(token), refresh(token)));
        for (Future<String> answer : sent) {
            get(answer);
        }
        assertEquals(6, alive());
        assertEquals(1, logins(), "한 로그인이 여럿이 됐다");

        authService.refresh(get(sent.get(3)));

        assertEquals(1, alive());
    }

    @Test
    @DisplayName("내준 토큰 둘이 함께 쓰여도 둘 다 이어진다 — 서로 기다리다 멈추지 않는다")
    void twoBranchesAtOnce() throws Exception {
        String one = authService.refresh(token).refreshTokenRaw();
        String other = authService.refresh(token).refreshTokenRaw();

        List<Future<String>> sent = overlap(List.of(refresh(one), refresh(other)));

        authService.refresh(get(sent.get(0)));
        authService.refresh(get(sent.get(1)));
        assertEquals(1, logins());
    }

    @Test
    @DisplayName("재발급과 로그아웃이 겹치면 어느 쪽이 먼저여도 그 로그인은 끝나 있고, 다른 기기는 그대로다")
    void logoutWins() throws Exception {
        for (boolean isRefreshFirst : List.of(true, false)) {
            String mine = authService.login(email, PASSWORD).tokens().refreshTokenRaw();
            int others = alive() - 1;

            List<Future<String>> sent = overlap(inOrder(isRefreshFirst, refresh(mine), () -> {
                authService.logout(userId, mine);
                return null;
            }));

            assertEquals(others, alive(), "로그아웃한 로그인이 살아남았다. 재발급이 먼저=" + isRefreshFirst);
            if (isRefreshFirst) {
                assertInvalid(get(sent.get(0)));
            } else {
                assertRejected(sent.get(1));
            }
        }
        authService.refresh(token);
    }

    @Test
    @DisplayName("재발급과 비밀번호 변경이 겹치면 어느 쪽이 먼저여도 살아 있는 로그인이 없다")
    void passwordChangeWins() throws Exception {
        String password = PASSWORD;
        for (boolean isRefreshFirst : List.of(true, false)) {
            String current = password;
            String next = "changed-" + isRefreshFirst;
            String mine = authService.login(email, current).tokens().refreshTokenRaw();

            List<Future<String>> sent = overlap(inOrder(isRefreshFirst, refresh(mine), () -> {
                userService.changePassword(userId, current, next);
                return null;
            }));

            assertEquals(0, alive(), "비밀번호를 바꿨는데 로그인이 살아남았다. 재발급이 먼저=" + isRefreshFirst);
            if (isRefreshFirst) {
                assertInvalid(get(sent.get(0)));
            } else {
                assertRejected(sent.get(1));
            }
            password = next;
        }
    }

    @Test
    @DisplayName("옛 비밀번호로 로그인하는 중에 비밀번호가 바뀌면 그 로그인은 남지 않는다 — 어느 쪽이 먼저 끝나도")
    void loginWithTheOldPasswordDoesNotSurvive() throws Exception {
        // 로그인이 아직 끝나지(커밋되지) 않았는데 비밀번호를 바꾼다
        List<Future<?>> change = new ArrayList<>();
        transactions.executeWithoutResult(tx -> {
            authService.login(email, PASSWORD);
            change.add(pool.submit(() -> userService.changePassword(userId, PASSWORD, "changed-first")));
            awaitDoneOrWaiting(change.get(0));
        });
        change.get(0).get(WAIT_SECONDS, TimeUnit.SECONDS);
        assertEquals(0, alive(), "먼저 시작한 로그인이 살아남았다");

        // 비밀번호를 확인한 직후에 바뀐다
        doAnswer(call -> {
            Object matches = call.callRealMethod();
            reset(passwordEncoder);
            pool.submit(() -> userService.changePassword(userId, "changed-first", "changed-again")).get(WAIT_SECONDS, TimeUnit.SECONDS);
            return matches;
        }).when(passwordEncoder).matches(eq("changed-first"), anyString());
        ApiException e = assertThrows(ApiException.class, () -> authService.login(email, "changed-first"));
        assertEquals(ErrorCode.INVALID_CREDENTIALS, e.errorCode());
        assertEquals(0, alive());
    }

    @Test
    @DisplayName("재발급과 탈퇴가 겹치면 어느 쪽이 먼저여도 남는 행이 없고, 늦은 재발급은 거절된다")
    void withdrawalWins() throws Exception {
        for (boolean isRefreshFirst : List.of(true, false)) {
            List<Future<String>> sent = overlap(inOrder(isRefreshFirst, refresh(token), () -> {
                userService.delete(userId, PASSWORD, null);
                return null;
            }));

            assertEquals(0, jdbc.queryForObject("select count(*) from refresh_tokens where user_id = ?",
                    Integer.class, userId));
            if (isRefreshFirst) {
                assertInvalid(get(sent.get(0)));
            } else {
                assertRejected(sent.get(1));
            }
            setUp();
        }
    }

    @Test
    @DisplayName("새 토큰을 만들다 실패하면 모두 되돌려진다 — 쓰던 토큰이 끝나지 않아 다시 보내면 된다")
    void failureLeavesTheLoginAsItWas() {
        doThrow(new IllegalStateException("서명 실패")).when(jwtProvider).issueAccessToken(anyLong(), anyString(), any());

        assertThrows(IllegalStateException.class, () -> authService.refresh(token));

        reset(jwtProvider);
        assertEquals(1, alive());
        assertEquals(1, jdbc.queryForObject("select count(*) from refresh_tokens where user_id = ?", Integer.class, userId));
        authService.refresh(token);
    }

    // ── 도우미

    private Callable<String> refresh(String rawToken) {
        return () -> authService.refresh(rawToken).refreshTokenRaw();
    }

    private static List<Callable<String>> inOrder(boolean isFirst, Callable<String> one, Callable<String> other) {
        return isFirst ? List.of(one, other) : List.of(other, one);
    }

    /** 사용자 행을 쥔 채 차례로 보내 줄을 세운 다음 놓는다. 먼저 선 것이 먼저 끝난다 */
    private List<Future<String>> overlap(List<Callable<String>> requests) throws Exception {
        List<Future<String>> sent = new ArrayList<>();
        transactions.executeWithoutResult(tx -> {
            jdbc.queryForList("select 1 from users where id = ? for update", userId);
            for (Callable<String> request : requests) {
                sent.add(pool.submit(request));
                awaitWaiting(sent.size());
            }
        });
        for (Future<String> request : sent) {
            try {
                request.get(WAIT_SECONDS, TimeUnit.SECONDS);
            } catch (ExecutionException e) {
                assertTrue(e.getCause() instanceof ApiException, () -> "뜻밖의 실패: " + e.getCause());
            }
        }
        return sent;
    }

    private static String get(Future<String> answer) throws Exception {
        return answer.get(WAIT_SECONDS, TimeUnit.SECONDS);
    }

    private static void assertRejected(Future<String> answer) {
        ExecutionException e = assertThrows(ExecutionException.class, () -> get(answer));
        assertEquals(ErrorCode.TOKEN_INVALID, ((ApiException) e.getCause()).errorCode());
    }

    private void assertInvalid(String rawToken) {
        ApiException e = assertThrows(ApiException.class, () -> authService.refresh(rawToken));
        assertEquals(ErrorCode.TOKEN_INVALID, e.errorCode());
    }

    private int alive() {
        return jdbc.queryForObject("select count(*) from refresh_tokens where user_id = ? and revoked_at is null",
                Integer.class, userId);
    }

    private int logins() {
        return jdbc.queryForObject("select count(distinct login_id) from refresh_tokens where user_id = ?",
                Integer.class, userId);
    }

    /** 끝났거나 잠금을 기다리고 있을 때까지 */
    private void awaitDoneOrWaiting(Future<?> request) {
        sleepUntil(() -> request.isDone() || waiting() == 1);
    }

    /** 이 DB에서 잠금을 기다리는 연결이 {@code count}개가 될 때까지 기다린다 */
    private void awaitWaiting(int count) {
        sleepUntil(() -> waiting() == count);
    }

    private static void sleepUntil(BooleanSupplier isReady) {
        long until = System.nanoTime() + Duration.ofSeconds(WAIT_SECONDS).toNanos();
        while (!isReady.getAsBoolean()) {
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
}
