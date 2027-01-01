package com.fitness.backend.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fitness.backend.auth.domain.RefreshToken;
import com.fitness.backend.auth.jwt.OpaqueTokenFactory;
import com.fitness.backend.auth.repository.RefreshTokenRepository;
import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * 리프레시 회전과 재사용 감지.
 *
 * <p>끝난 토큰이 다시 왔을 때 유예 창 안팎의 동작이 갈리는 것이 핵심이다. 창 안이면 새 토큰을 받지 못한 것으로 보아 이어 주고,
 * 창 밖이면 둘이 나눠 쓰는 것으로 보아 <b>그 로그인</b>을 끝낸다. 겹쳐 오는 요청은 {@link LoginConcurrencyTest}가 본다.
 */
@SpringBootTest
@Transactional
class RefreshRotationTest {

    @Autowired AuthService authService;
    @Autowired RefreshTokenRepository refreshTokenRepository;
    @Autowired OpaqueTokenFactory opaqueTokenFactory;

    private String email;

    @BeforeEach
    void setUp() {
        email = "u" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    private AuthService.AuthResult signUp() {
        return authService.signUp(email, "hunter2hunter2", "민석");
    }

    private RefreshToken row(String rawToken) {
        return refreshTokenRepository.findByTokenHash(opaqueTokenFactory.hash(rawToken)).orElseThrow();
    }

    private List<RefreshToken> tokensOf(Long userId) {
        return refreshTokenRepository.findAll().stream()
                .filter(t -> t.getUserId().equals(userId))
                .toList();
    }

    @Test
    @DisplayName("재발급하면 옛 토큰이 폐기되고 새 토큰이 생긴다")
    void rotates() {
        AuthService.AuthResult signedUp = signUp();
        String first = signedUp.tokens().refreshTokenRaw();

        TokenPair rotated = authService.refresh(first);

        assertNotEquals(first, rotated.refreshTokenRaw());
        assertTrue(row(first).isRevoked(), "옛 토큰이 폐기되지 않았다");
        assertTrue(!row(rotated.refreshTokenRaw()).isRevoked(), "새 토큰이 살아 있지 않다");
    }

    @Test
    @DisplayName("재발급할 때마다 만료가 다시 잡힌다 — 계속 쓰면 로그인이 끊기지 않는다")
    void slidingExpiry() {
        AuthService.AuthResult signedUp = signUp();
        OffsetDateTime firstExpiry = row(signedUp.tokens().refreshTokenRaw()).getExpiresAt();

        TokenPair rotated = authService.refresh(signedUp.tokens().refreshTokenRaw());

        assertTrue(!row(rotated.refreshTokenRaw()).getExpiresAt().isBefore(firstExpiry),
                "새 토큰의 만료가 앞당겨졌다");
    }

    // ── 끝난 토큰이 다시 왔을 때(결정 기록 D-56)

    @Test
    @DisplayName("재발급의 답을 받지 못해 같은 토큰을 또 보내면 이어 준다 — 먼저 내준 것도 늦게 닿을 수 있어 살려 둔다")
    void lostAnswerIsRecovered() {
        String first = signUp().tokens().refreshTokenRaw();

        String lost = authService.refresh(first).refreshTokenRaw();
        String again = authService.refresh(first).refreshTokenRaw();

        assertNotEquals(lost, again);
        assertFalse(row(lost).isRevoked(), "먼저 내준 토큰이 끝났다");
        assertFalse(row(again).isRevoked(), "다시 내준 토큰이 살아 있지 않다");
        assertEquals(row(first).getLoginId(), row(again).getLoginId(), "다른 로그인이 됐다");
    }

    @Test
    @DisplayName("둘을 내줬으면 쓰인 것 하나만 남는다 — 어느 쪽이 쓰여도 같다")
    void onlyTheUsedBranchRemains() {
        for (boolean isFirstUsed : List.of(true, false)) {
            email = "b" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
            AuthService.AuthResult signedUp = signUp();
            String first = signedUp.tokens().refreshTokenRaw();
            String one = authService.refresh(first).refreshTokenRaw();
            String other = authService.refresh(first).refreshTokenRaw();

            authService.refresh(isFirstUsed ? one : other);

            assertTrue(row(one).isRevoked() && row(other).isRevoked(), "쓰이지 않은 토큰이 남았다");
            assertEquals(1, alive(signedUp.user().getId()), "살아 있는 토큰 수가 다르다");
        }
    }

    @Test
    @DisplayName("유예는 처음 끝난 때부터 센다 — 다시 와도 늘지 않는다")
    void graceIsNotExtended() {
        String first = signUp().tokens().refreshTokenRaw();
        authService.refresh(first);
        OffsetDateTime endedAt = OffsetDateTime.now().minusSeconds(29);
        forceRevokedAt(row(first), endedAt);

        authService.refresh(first);

        assertEquals(endedAt, row(first).getRevokedAt(), "끝난 때가 바뀌었다");
        forceRevokedAt(row(first), endedAt.minusSeconds(2));
        assertInvalid(first);
    }

    @Test
    @DisplayName("오래전에 끝난 토큰은 그 로그인이 방금 재발급했어도 오래된 것이다 — 유예로 이어 주지 않는다")
    void laterRotationDoesNotRefreshAnOldToken() {
        String old = signUp().tokens().refreshTokenRaw();
        String current = authService.refresh(old).refreshTokenRaw();
        forceRevokedAt(row(old), OffsetDateTime.now().minusMinutes(30));

        String next = authService.refresh(current).refreshTokenRaw();

        assertInvalid(old);
        assertInvalid(next);
    }

    @Test
    @DisplayName("유예가 지나 다시 오면 그 로그인만 끝낸다 — 새 토큰을 받아 간 쪽도 다시 로그인하고, 다른 기기는 그대로다")
    void reuseOutsideGraceEndsOnlyThatLogin() {
        AuthService.AuthResult signedUp = signUp();
        String stolen = signedUp.tokens().refreshTokenRaw();
        String otherDevice = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();
        // 도둑이 먼저 써서 새 토큰을 받아 간다
        String thief = authService.refresh(stolen).refreshTokenRaw();
        forceRevokedAt(row(stolen), OffsetDateTime.now().minusHours(1));

        assertInvalid(stolen);

        assertInvalid(thief);
        assertEquals(1, alive(signedUp.user().getId()), "다른 기기의 로그인만 남아야 한다");
        authService.refresh(otherDevice);
    }

    @Test
    @DisplayName("둘이 나눠 쓰면 드러난다 — 쓰이지 않아 끝난 쪽이 유예가 지나 오면 그 로그인이 끝난다")
    void sharedLoginIsDetected() {
        AuthService.AuthResult signedUp = signUp();
        String first = signedUp.tokens().refreshTokenRaw();
        String owner = authService.refresh(first).refreshTokenRaw();
        String thief = authService.refresh(first).refreshTokenRaw();
        authService.refresh(thief);
        forceRevokedAt(row(owner), OffsetDateTime.now().minusMinutes(30));

        assertInvalid(owner);

        assertEquals(0, alive(signedUp.user().getId()), "나눠 쓰던 로그인이 살아남았다");
    }

    // ── 끝낸 로그인은 유예 안이어도 되살아나지 않는다

    @Test
    @DisplayName("로그아웃하면 그 로그인에서 내준 것이 모두 끝난다 — 방금 쓴 토큰이 늦게 다시 와도 되살아나지 않는다")
    void logoutEndsEveryTokenOfTheLogin() {
        AuthService.AuthResult signedUp = signUp();
        String first = signedUp.tokens().refreshTokenRaw();
        String one = authService.refresh(first).refreshTokenRaw();
        String other = authService.refresh(first).refreshTokenRaw();

        assertTrue(authService.logout(signedUp.user().getId(), one));

        List.of(first, one, other).forEach(this::assertInvalid);
        assertEquals(0, alive(signedUp.user().getId()));
    }

    @Test
    @DisplayName("재발급의 답을 받지 못한 채 로그아웃해도 그 로그인이 끝난다 — 쿠키의 토큰은 이미 끝난 것이다")
    void logoutWithRotatedTokenEndsTheLogin() {
        AuthService.AuthResult signedUp = signUp();
        String first = signedUp.tokens().refreshTokenRaw();
        String lost = authService.refresh(first).refreshTokenRaw();

        assertTrue(authService.logout(signedUp.user().getId(), first));

        assertTrue(row(lost).isRevoked(), "받지 못한 토큰이 살아 있다");
        assertInvalid(first);
    }

    @Test
    @DisplayName("모든 로그인을 끝내면(비밀번호 변경 · 구글 연결) 어느 기기도 유예로 되살아나지 않는다")
    void endingEveryLoginLeavesNothingToRecover() {
        AuthService.AuthResult signedUp = signUp();
        String phone = signedUp.tokens().refreshTokenRaw();
        String pc = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();
        authService.refresh(phone);

        refreshTokenRepository.revokeAllByUserId(signedUp.user().getId(), OffsetDateTime.now());

        assertInvalid(phone);
        assertInvalid(pc);
        assertEquals(0, alive(signedUp.user().getId()));
    }

    @Test
    @DisplayName("이미 끝낸 로그인의 토큰은 언제 와도 거절만 한다 — 새로 한 로그인을 건드리지 않는다")
    void endedLoginIsOnlyRejected() {
        AuthService.AuthResult signedUp = signUp();
        String old = signedUp.tokens().refreshTokenRaw();
        authService.logout(signedUp.user().getId(), old);
        String now = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();
        forceRevokedAt(row(old), OffsetDateTime.now().minusHours(1));

        assertInvalid(old);

        authService.refresh(now);
    }

    // ── 로그인 번호

    @Test
    @DisplayName("로그인마다 번호가 다르고, 재발급한 토큰은 물려받는다")
    void eachLoginHasItsOwnId() {
        AuthService.AuthResult signedUp = signUp();
        String pc = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();
        UUID phoneLogin = row(signedUp.tokens().refreshTokenRaw()).getLoginId();
        UUID pcLogin = row(pc).getLoginId();

        assertNotNull(phoneLogin);
        assertNotNull(pcLogin);
        assertNotEquals(phoneLogin, pcLogin);
        assertEquals(pcLogin, row(authService.refresh(pc).refreshTokenRaw()).getLoginId());
    }

    @Test
    @DisplayName("V29 전부터 쓰던 로그인은 다음 재발급에서 저마다 번호를 얻고, 그때 답을 잃어도 이어진다")
    void existingLoginsGetIdsWhenUsed() {
        AuthService.AuthResult signedUp = signUp();
        String phone = signedUp.tokens().refreshTokenRaw();
        String pc = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();
        forceNoLogin(phone);
        forceNoLogin(pc);

        String phoneNext = authService.refresh(phone).refreshTokenRaw();
        String pcNext = authService.refresh(pc).refreshTokenRaw();

        assertNotNull(row(phoneNext).getLoginId());
        assertNotEquals(row(phoneNext).getLoginId(), row(pcNext).getLoginId(), "두 기기가 한 로그인이 됐다");
        assertEquals(row(phoneNext).getLoginId(), row(authService.refresh(phone).refreshTokenRaw()).getLoginId());
    }

    @Test
    @DisplayName("V29 전부터 쓰던 로그인도 로그아웃하면 그것만 끝난다 — 답을 잃은 쿠키가 나중에 다시 와도 그렇다")
    void existingLoginCanLogOut() {
        AuthService.AuthResult signedUp = signUp();
        String phone = signedUp.tokens().refreshTokenRaw();
        String pc = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();
        forceNoLogin(phone);
        forceNoLogin(pc);

        authService.logout(signedUp.user().getId(), phone);

        assertInvalid(phone);
        forceRevokedAt(row(phone), OffsetDateTime.now().minusHours(1));
        assertInvalid(phone);
        authService.refresh(pc);
    }

    @Test
    @DisplayName("V29 전부터 쓰던 로그인을 모두 끝낸 뒤(비밀번호 변경 · 구글 연결) 늦게 온 기기는 거절만 한다 — 새로 한 로그인은 그대로다")
    void existingLoginsEndedTogetherAreOnlyRejected() {
        AuthService.AuthResult signedUp = signUp();
        String phone = signedUp.tokens().refreshTokenRaw();
        String pc = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();
        forceNoLogin(phone);
        forceNoLogin(pc);

        refreshTokenRepository.revokeAllByUserId(signedUp.user().getId(), OffsetDateTime.now().minusDays(1));
        String again = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();

        assertInvalid(pc);
        authService.refresh(again);
        assertNotEquals(row(phone).getLoginId(), row(pc).getLoginId(), "두 기기가 한 로그인이 됐다");
    }

    @Test
    @DisplayName("모두 끝내도 이미 있던 번호는 바꾸지 않는다")
    void endingEveryLoginKeepsIds() {
        AuthService.AuthResult signedUp = signUp();
        String phone = signedUp.tokens().refreshTokenRaw();
        UUID loginId = row(phone).getLoginId();

        refreshTokenRepository.revokeAllByUserId(signedUp.user().getId(), OffsetDateTime.now());

        assertEquals(loginId, row(phone).getLoginId());
    }

    @Test
    @DisplayName("V29 전의 서버가 끝낸 토큰은 그때의 규칙을 따른다 — 유예 안이면 그 요청만 거절, 밖이면 모든 로그인을 끝낸다")
    void tokensEndedBeforeLoginIdsKeepTheOldRule() {
        AuthService.AuthResult signedUp = signUp();
        String old = signedUp.tokens().refreshTokenRaw();
        authService.refresh(old);
        forceNoLogin(old);

        assertInvalid(old);
        assertEquals(1, alive(signedUp.user().getId()), "유예 안인데 로그인을 끝냈다");

        forceRevokedAt(row(old), OffsetDateTime.now().minusHours(1));
        assertInvalid(old);
        assertEquals(0, alive(signedUp.user().getId()), "도둑의 토큰이 살아남았다");
    }

    private long alive(Long userId) {
        return tokensOf(userId).stream().filter(t -> !t.isRevoked()).count();
    }

    private void assertInvalid(String rawToken) {
        ApiException e = assertThrows(ApiException.class, () -> authService.refresh(rawToken));
        assertEquals(ErrorCode.TOKEN_INVALID, e.errorCode());
    }

    /** {@code revoke()}는 이미 폐기된 값을 덮어쓰지 않으므로 리플렉션으로 되돌린다. */
    private void forceRevokedAt(RefreshToken token, OffsetDateTime at) {
        force(token, "revokedAt", at);
    }

    /** V29 전에 만든 행으로 되돌린다. */
    private void forceNoLogin(String rawToken) {
        force(row(rawToken), "loginId", null);
    }

    private static void force(RefreshToken token, String name, Object value) {
        try {
            var field = RefreshToken.class.getDeclaredField(name);
            field.setAccessible(true);
            field.set(token, value);
        } catch (ReflectiveOperationException ex) {
            throw new IllegalStateException(ex);
        }
    }

    @Test
    @DisplayName("만료된 토큰으로는 재발급할 수 없다")
    void expiredTokenRejected() {
        AuthService.AuthResult signedUp = signUp();
        String raw = signedUp.tokens().refreshTokenRaw();
        force(row(raw), "expiresAt", OffsetDateTime.now().minusDays(1));

        assertInvalid(raw);
    }

    @Test
    @DisplayName("존재하지 않는 토큰은 거부한다")
    void unknownTokenRejected() {
        ApiException e = assertThrows(ApiException.class, () -> authService.refresh("never-issued"));
        assertEquals(ErrorCode.TOKEN_INVALID, e.errorCode());
    }

    @Test
    @DisplayName("남의 리프레시 토큰을 넘겨 로그아웃시킬 수 없다")
    void logoutOnlyAffectsOwnToken() {
        AuthService.AuthResult victim = signUp();
        email = "other" + UUID.randomUUID().toString().substring(0, 6) + "@example.com";
        AuthService.AuthResult attacker = signUp();

        assertFalse(authService.logout(attacker.user().getId(), victim.tokens().refreshTokenRaw()),
                "남의 쿠키인데 지워도 된다고 했다");

        assertTrue(!row(victim.tokens().refreshTokenRaw()).isRevoked(),
                "다른 사용자가 넘긴 토큰이 폐기됐다");
    }

    @Test
    @DisplayName("로그아웃은 그 기기만 — 같은 사람의 다른 기기는 그대로다")
    void logoutKeepsOtherDevices() {
        AuthService.AuthResult phone = signUp();
        String pc = authService.login(email, "hunter2hunter2").tokens().refreshTokenRaw();

        assertTrue(authService.logout(phone.user().getId(), phone.tokens().refreshTokenRaw()));

        assertTrue(row(phone.tokens().refreshTokenRaw()).isRevoked());
        authService.refresh(pc);
    }
}
