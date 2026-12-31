package com.fitness.backend.user.web;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.repository.RefreshTokenRepository;
import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.notification.domain.PushSubscription;
import com.fitness.backend.notification.repository.PushSubscriptionRepository;
import com.fitness.backend.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

/** 프로필 조회·수정·탈퇴. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class UserProfileTest {

    @Autowired MockMvc mvc;
    @Autowired AuthService authService;
    @Autowired UserRepository userRepository;
    @Autowired RefreshTokenRepository refreshTokenRepository;
    @Autowired PushSubscriptionRepository pushSubscriptionRepository;
    @Autowired EntityManager em;

    private String email;
    private String bearer;
    private Long userId;

    @BeforeEach
    void setUp() {
        email = "u" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        AuthService.AuthResult result = authService.signUp(email, "hunter2hunter2", "민석");
        bearer = "Bearer " + result.tokens().accessToken();
        userId = result.user().getId();
    }

    @Test
    @DisplayName("프로필 응답은 계정 정보와 로그인 방법만 준다 — 훈련 목표(profile)는 없다")
    void meHasAccountFieldsOnly() throws Exception {
        mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(userId))
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.nickname").value("민석"))
                .andExpect(jsonPath("$.createdAt").exists())
                .andExpect(jsonPath("$.loginMethods.password").value(true))
                .andExpect(jsonPath("$.profile").doesNotExist());
    }

    @Test
    @DisplayName("닉네임을 바꾸면 응답과 다음 조회에 반영된다")
    void updateNickname() throws Exception {
        mvc.perform(patch("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"민석2\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.nickname").value("민석2"));

        mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(jsonPath("$.nickname").value("민석2"));
    }

    // ── 기록 화면의 RIR 설정(V28, 결정 기록 D-48)

    @Test
    @DisplayName("RIR 설정은 처음에 빠른 입력이 켜져 있고 직전 RIR 참고는 꺼져 있다")
    void rirSettingsDefaults() throws Exception {
        expectRirSettings(true, false);
    }

    @Test
    @DisplayName("RIR 설정은 하나씩 따로 바뀌고 저장된다. 닉네임과 몸무게는 그대로다")
    void rirSettingsChangeSeparately() throws Exception {
        patchMe("{\"bodyWeightKg\":72.5}").andExpect(status().isOk());

        patchMe("{\"rirLastReference\":true}").andExpect(status().isOk())
                .andExpect(jsonPath("$.rirQuickInput").value(true))
                .andExpect(jsonPath("$.rirLastReference").value(true));
        expectRirSettings(true, true);
        patchMe("{\"rirQuickInput\":false}").andExpect(status().isOk());
        expectRirSettings(false, true);
        patchMe("{\"rirLastReference\":false}").andExpect(status().isOk());
        expectRirSettings(false, false);
        patchMe("{\"rirQuickInput\":true,\"rirLastReference\":true}").andExpect(status().isOk());
        expectRirSettings(true, true)
                .andExpect(jsonPath("$.nickname").value("민석"))
                .andExpect(jsonPath("$.bodyWeightKg").value(72.5));
    }

    @Test
    @DisplayName("보내지 않거나 null이면 RIR 설정을 바꾸지 않는다 — 이 값을 모르는 화면의 수정도 그렇다")
    void rirSettingsKeptWhenAbsent() throws Exception {
        patchMe("{\"rirQuickInput\":false,\"rirLastReference\":true}").andExpect(status().isOk());

        patchMe("{\"nickname\":\"민석2\"}").andExpect(status().isOk());
        patchMe("{\"rirQuickInput\":null,\"rirLastReference\":null}").andExpect(status().isOk());
        patchMe("{}").andExpect(status().isOk());

        expectRirSettings(false, true).andExpect(jsonPath("$.nickname").value("민석2"));
    }

    @Test
    @DisplayName("참·거짓이 아닌 RIR 설정은 400이고, 함께 보낸 다른 값도 바꾸지 않는다")
    void rirSettingsRejectOthers() throws Exception {
        for (String value : new String[] {"\"켬\"", "[]", "{}"}) {
            for (String field : new String[] {"rirQuickInput", "rirLastReference"}) {
                patchMe("{\"nickname\":\"바뀜\",\"" + field + "\":" + value + "}").andExpect(status().isBadRequest())
                        .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
            }
        }
        expectRirSettings(true, false).andExpect(jsonPath("$.nickname").value("민석"));
    }

    @Test
    @DisplayName("RIR 설정은 계정마다 따로다")
    void rirSettingsArePerAccount() throws Exception {
        String other = "Bearer " + authService.signUp("o" + UUID.randomUUID().toString().substring(0, 8) + "@example.com",
                "hunter2hunter2", "지수").tokens().accessToken();

        patchMe("{\"rirQuickInput\":false,\"rirLastReference\":true}").andExpect(status().isOk());

        mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(jsonPath("$.rirQuickInput").value(true))
                .andExpect(jsonPath("$.rirLastReference").value(false));
    }

    private ResultActions patchMe(String body) throws Exception {
        return mvc.perform(patch("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer)
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    /** DB에서 다시 읽는다 — 이 클래스는 한 트랜잭션이라 비우지 않으면 고친 엔티티를 그대로 돌려받는다 */
    private ResultActions expectRirSettings(boolean quickInput, boolean lastReference) throws Exception {
        em.flush();
        em.clear();
        return mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rirQuickInput").value(quickInput))
                .andExpect(jsonPath("$.rirLastReference").value(lastReference));
    }

    @Test
    @DisplayName("닉네임 길이 제한을 넘기면 VALIDATION_ERROR와 필드 사유를 준다")
    void nicknameTooLong() throws Exception {
        String tooLong = "가".repeat(51);
        mvc.perform(patch("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"" + tooLong + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].field").value("nickname"));
    }

    @Test
    @DisplayName("탈퇴하면 계정과 리프레시 토큰이 함께 지워진다 (CASCADE)")
    void deleteRemovesUserAndTokens() throws Exception {
        assertTrue(refreshTokenRepository.findAll().stream()
                .anyMatch(t -> t.getUserId().equals(userId)), "사전 조건: 토큰이 있어야 한다");

        mvc.perform(delete("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"hunter2hunter2\"}"))
                .andExpect(status().isNoContent());

        // JPA는 users DELETE를 곧바로 내보내지 않는다. 뒤이은 조회 대상이
        // refresh_tokens라 Hibernate가 겹치지 않는다고 보고 auto-flush를 건너뛴다.
        // DB 캐스케이드는 DELETE가 실제로 나간 뒤에야 작동하므로 여기서 밀어준다.
        userRepository.flush();

        assertTrue(userRepository.findById(userId).isEmpty(), "사용자가 남아 있다");
        assertTrue(refreshTokenRepository.findAll().stream()
                .noneMatch(t -> t.getUserId().equals(userId)), "리프레시 토큰이 남아 있다");
    }

    @Test
    @DisplayName("비밀번호가 틀리면 탈퇴하지 않는다 — 토큰만으로 지워지면 안 된다")
    void deleteRequiresPassword() throws Exception {
        mvc.perform(delete("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"wrong-password\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

        assertTrue(userRepository.findById(userId).isPresent(), "계정이 지워졌다");
    }

    @Test
    @DisplayName("탈퇴 시 리프레시 쿠키도 만료시킨다")
    void deleteClearsCookie() throws Exception {
        mvc.perform(delete("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"hunter2hunter2\"}"))
                .andExpect(status().isNoContent())
                .andExpect(result -> {
                    String setCookie = result.getResponse().getHeader(HttpHeaders.SET_COOKIE);
                    if (setCookie == null || !setCookie.contains("Max-Age=0")) {
                        throw new AssertionError("쿠키가 만료되지 않았다: " + setCookie);
                    }
                });
    }

    // ── 비밀번호 변경

    @Test
    @DisplayName("비밀번호를 바꾸면 새 값으로 로그인되고 옛 값은 막힌다")
    void changePasswordSwapsCredential() throws Exception {
        mvc.perform(patch("/api/v1/users/me/password").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"hunter2hunter2\",\"newPassword\":\"hunter3hunter3\"}"))
                .andExpect(status().isNoContent());

        assertDoesNotThrow(() -> authService.login(email, "hunter3hunter3"), "새 비밀번호로 로그인되지 않는다");
        assertThrows(ApiException.class, () -> authService.login(email, "hunter2hunter2"),
                "옛 비밀번호가 아직 통한다");
    }

    /**
     * 이 검사가 4.8의 핵심이다. 비밀번호를 바꾸는 동기 중 하나가 "계정이 털린 것
     * 같다"인데, 기존 세션이 살아 있으면 바꿔도 목적을 이루지 못한다.
     */
    @Test
    @DisplayName("비밀번호를 바꾸면 그 사용자의 리프레시 토큰이 전부 폐기된다")
    void changePasswordRevokesAllRefreshTokens() throws Exception {
        authService.login(email, "hunter2hunter2"); // 다른 기기에서 한 번 더 로그인한 상황
        assertTrue(refreshTokenRepository.findAll().stream()
                .filter(t -> t.getUserId().equals(userId))
                .anyMatch(t -> !t.isRevoked()), "사전 조건: 살아 있는 토큰이 있어야 한다");

        mvc.perform(patch("/api/v1/users/me/password").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"hunter2hunter2\",\"newPassword\":\"hunter3hunter3\"}"))
                .andExpect(status().isNoContent());

        assertTrue(refreshTokenRepository.findAll().stream()
                .filter(t -> t.getUserId().equals(userId))
                .allMatch(t -> t.isRevoked()), "살아 있는 리프레시 토큰이 남아 있다");
    }

    /**
     * 비밀번호 변경은 모든 기기를 로그아웃시키고, 로그아웃한 기기에는 알림을 보내지 않는다(「알림_설계서」 4.1).
     * 남의 폰·공용 PC에서 켜 둔 알림이 세션을 끊은 뒤에도 계속 오지 않게.
     */
    @Test
    @DisplayName("비밀번호를 바꾸면 그 사용자의 알림 기기(푸시 구독)가 모두 지워진다 — 다른 사람 것은 그대로")
    void changePasswordRemovesPushSubscriptions() throws Exception {
        pushSubscriptionRepository.save(PushSubscription.of(userId, pushEndpoint(), "p256dh", "auth"));
        pushSubscriptionRepository.save(PushSubscription.of(userId, pushEndpoint(), "p256dh", "auth"));
        Long other = authService.signUp("o" + UUID.randomUUID().toString().substring(0, 8) + "@example.com",
                "hunter2hunter2", "지수").user().getId();
        pushSubscriptionRepository.save(PushSubscription.of(other, pushEndpoint(), "p256dh", "auth"));

        mvc.perform(patch("/api/v1/users/me/password").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"hunter2hunter2\",\"newPassword\":\"hunter3hunter3\"}"))
                .andExpect(status().isNoContent());

        assertEquals(0, pushSubscriptionRepository.countByUserId(userId), "비밀번호를 바꾼 사람의 알림 기기가 남아 있다");
        assertEquals(1, pushSubscriptionRepository.countByUserId(other));
    }

    private static String pushEndpoint() {
        return "https://fcm.googleapis.com/fcm/send/" + UUID.randomUUID();
    }

    @Test
    @DisplayName("현재 비밀번호가 틀리면 바꾸지 않는다 — 토큰만으로 바뀌면 안 된다")
    void changePasswordRequiresCurrent() throws Exception {
        mvc.perform(patch("/api/v1/users/me/password").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"wrong-password\",\"newPassword\":\"hunter3hunter3\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

        assertDoesNotThrow(() -> authService.login(email, "hunter2hunter2"), "비밀번호가 바뀌었다");
    }

    @Test
    @DisplayName("현재와 같은 값으로는 바꿀 수 없다")
    void changePasswordRejectsSameValue() throws Exception {
        mvc.perform(patch("/api/v1/users/me/password").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"hunter2hunter2\",\"newPassword\":\"hunter2hunter2\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    @DisplayName("새 비밀번호는 가입과 같은 8~72자 규칙을 따른다 (명세 4.1)")
    void changePasswordAppliesSignUpRule() throws Exception {
        mvc.perform(patch("/api/v1/users/me/password").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"hunter2hunter2\",\"newPassword\":\"short7c\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].field").value("newPassword"));
    }

    @Test
    @DisplayName("비밀번호 변경 시 리프레시 쿠키도 만료시킨다")
    void changePasswordClearsCookie() throws Exception {
        mvc.perform(patch("/api/v1/users/me/password").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"hunter2hunter2\",\"newPassword\":\"hunter3hunter3\"}"))
                .andExpect(status().isNoContent())
                .andExpect(result -> {
                    String setCookie = result.getResponse().getHeader(HttpHeaders.SET_COOKIE);
                    if (setCookie == null || !setCookie.contains("Max-Age=0")) {
                        throw new AssertionError("쿠키가 만료되지 않았다: " + setCookie);
                    }
                });
    }

    @Test
    @DisplayName("토큰 없이는 프로필에 접근할 수 없다")
    void requiresAuth() throws Exception {
        mvc.perform(get("/api/v1/users/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AUTHENTICATION_REQUIRED"));
    }
}
