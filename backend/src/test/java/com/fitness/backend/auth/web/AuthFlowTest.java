package com.fitness.backend.auth.web;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.repository.RefreshTokenRepository;
import com.fitness.backend.user.repository.UserRepository;
import jakarta.servlet.http.Cookie;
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
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.ResultMatcher;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 가입 → 로그인 → 재발급(회전) → 로그아웃 전체 흐름. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class AuthFlowTest {

    private static final ResultMatcher COOKIE_CLEARED =
            header().string(HttpHeaders.SET_COOKIE, containsString("refreshToken=; Path=/api/v1/auth; Max-Age=0"));
    private static final ResultMatcher COOKIE_UNTOUCHED = header().doesNotExist(HttpHeaders.SET_COOKIE);

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper om;
    @Autowired UserRepository userRepository;
    @Autowired RefreshTokenRepository refreshTokenRepository;

    private String email;

    @BeforeEach
    void setUp() {
        email = "u" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    private MvcResult signUp() throws Exception {
        String body = "{\"email\":\"" + email + "\",\"password\":\"hunter2hunter2\",\"nickname\":\"민석\"}";
        return mvc.perform(post("/api/v1/auth/signup")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andReturn();
    }

    /** {@code refreshToken=값; HttpOnly; ...} 에서 값만 꺼낸다. */
    private String refreshCookieOf(MvcResult result) {
        String setCookie = result.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertNotNull(setCookie, "Set-Cookie가 없다");
        return setCookie.substring(setCookie.indexOf('=') + 1, setCookie.indexOf(';'));
    }

    private String accessTokenOf(MvcResult result) throws Exception {
        JsonNode body = om.readTree(result.getResponse().getContentAsString());
        return body.get("accessToken").asString();
    }

    @Test
    @DisplayName("가입하면 바로 로그인 상태가 된다 — 토큰과 사용자 정보를 함께 준다")
    void signUpIssuesTokens() throws Exception {
        MvcResult result = signUp();
        JsonNode body = om.readTree(result.getResponse().getContentAsString());
        assertEquals("Bearer", body.get("tokenType").asString());
        assertEquals(1800, body.get("expiresIn").asInt());
        assertEquals(email, body.get("user").get("email").asString());
        assertTrue(userRepository.existsByEmail(email));
    }

    @Test
    @DisplayName("리프레시 토큰은 본문이 아니라 HttpOnly 쿠키로만 내려간다")
    void refreshTokenOnlyInCookie() throws Exception {
        MvcResult result = signUp();
        String setCookie = result.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertTrue(setCookie.contains("HttpOnly"), "HttpOnly가 없다: " + setCookie);
        assertTrue(setCookie.contains("SameSite=Strict"), "SameSite=Strict가 없다: " + setCookie);
        assertTrue(setCookie.contains("Path=/api/v1/auth"), "Path가 좁혀지지 않았다: " + setCookie);
        assertTrue(!result.getResponse().getContentAsString().contains("refreshToken"),
                "응답 본문에 리프레시 토큰이 노출됐다");
    }

    @Test
    @DisplayName("비밀번호는 해시로만 저장된다")
    void passwordIsHashed() throws Exception {
        signUp();
        String stored = userRepository.findByEmail(email).orElseThrow().getPasswordHash();
        assertNotEquals("hunter2hunter2", stored);
        assertTrue(stored.startsWith("$2"), "BCrypt 해시가 아니다: " + stored);
    }

    @Test
    @DisplayName("같은 이메일로 다시 가입하면 409")
    void duplicateEmail() throws Exception {
        signUp();
        String body = "{\"email\":\"" + email + "\",\"password\":\"hunter2hunter2\",\"nickname\":\"다른사람\"}";
        mvc.perform(post("/api/v1/auth/signup").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("EMAIL_ALREADY_EXISTS"));
    }

    @Test
    @DisplayName("없는 이메일과 틀린 비밀번호가 같은 오류를 낸다 — 가입 여부를 알려주지 않는다")
    void loginFailuresAreIndistinguishable() throws Exception {
        signUp();
        String wrongPw = "{\"email\":\"" + email + "\",\"password\":\"wrong-password\"}";
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(wrongPw))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

        String noUser = "{\"email\":\"nobody@example.com\",\"password\":\"hunter2hunter2\"}";
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(noUser))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));
    }

    @Test
    @DisplayName("재발급하면 리프레시 토큰이 새 값으로 바뀐다 (회전)")
    void refreshRotatesToken() throws Exception {
        MvcResult signUpResult = signUp();
        String oldCookie = refreshCookieOf(signUpResult);

        MvcResult refreshed = mvc.perform(post("/api/v1/auth/refresh")
                        .cookie(new Cookie("refreshToken", oldCookie)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").exists())
                .andReturn();

        assertNotEquals(oldCookie, refreshCookieOf(refreshed), "회전되지 않았다");
    }

    @Test
    @DisplayName("재발급의 답을 받지 못해 같은 쿠키로 또 보내면 새 쿠키를 다시 받는다 — 답의 모양은 처음과 같다")
    void sameCookieWithinGraceGetsAnotherCookie() throws Exception {
        String first = refreshCookieOf(signUp());
        String lost = refreshCookieOf(refresh(first).andExpect(status().isOk()).andReturn());

        MvcResult again = refresh(first)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.accessToken").exists())
                .andExpect(jsonPath("$.expiresIn").value(1800))
                .andReturn();

        assertNotEquals(lost, refreshCookieOf(again));
        refresh(refreshCookieOf(again)).andExpect(status().isOk());
    }

    @Test
    @DisplayName("로그아웃한 뒤에는 방금 쓴 쿠키가 늦게 다시 와도 로그인이 되살아나지 않는다")
    void logoutIsNotUndoneByALateRefresh() throws Exception {
        MvcResult mine = signUp();
        String first = refreshCookieOf(mine);
        String rotated = refreshCookieOf(refresh(first).andExpect(status().isOk()).andReturn());

        logout(mine, rotated).andExpect(COOKIE_CLEARED);

        refresh(first).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("TOKEN_INVALID")).andExpect(COOKIE_CLEARED);
    }

    @Test
    @DisplayName("재발급 실패 시 쿠키를 지운다 — 죽은 토큰으로 재시도를 반복하지 않게")
    void failedRefreshClearsCookie() throws Exception {
        MvcResult result = mvc.perform(post("/api/v1/auth/refresh")
                        .cookie(new Cookie("refreshToken", "garbage")))
                .andExpect(status().isUnauthorized())
                .andReturn();
        String setCookie = result.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertNotNull(setCookie);
        assertTrue(setCookie.contains("Max-Age=0"), "쿠키가 만료되지 않았다: " + setCookie);
    }

    @Test
    @DisplayName("쿠키가 아예 없으면 TOKEN_INVALID")
    void refreshWithoutCookie() throws Exception {
        mvc.perform(post("/api/v1/auth/refresh"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("TOKEN_INVALID"));
    }

    @Test
    @DisplayName("로그아웃하면 리프레시 토큰이 죽고 쿠키가 만료된다")
    void logoutRevokesToken() throws Exception {
        MvcResult signUpResult = signUp();
        String cookie = refreshCookieOf(signUpResult);

        logout(signUpResult, cookie).andExpect(COOKIE_CLEARED);

        refresh(cookie).andExpect(status().isUnauthorized());
    }

    /**
     * 쿠키는 브라우저의 모든 탭이 함께 쓴다. 옛 탭에서 로그아웃하면 그 사이 다른 탭에서 로그인한 사람의 쿠키가 실려 온다
     * (결정 기록 D-55).
     */
    @Test
    @DisplayName("다른 사람의 쿠키가 실려 온 로그아웃은 그 사람의 로그인도 쿠키도 건드리지 않는다")
    void logoutLeavesSomeoneElsesLogin() throws Exception {
        MvcResult mine = signUp();
        email = "b" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        String othersCookie = refreshCookieOf(signUp());

        logout(mine, othersCookie).andExpect(COOKIE_UNTOUCHED);

        refresh(othersCookie).andExpect(status().isOk());
    }

    @Test
    @DisplayName("쿠키가 없거나 모르는 값이거나 이미 폐기된 내 것이어도 로그아웃은 전처럼 되고 쿠키를 지운다")
    void logoutClearsUselessCookie() throws Exception {
        MvcResult mine = signUp();
        String cookie = refreshCookieOf(mine);

        mvc.perform(post("/api/v1/auth/logout").header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenOf(mine)))
                .andExpect(status().isNoContent()).andExpect(COOKIE_CLEARED);
        logout(mine, "garbage").andExpect(COOKIE_CLEARED);
        logout(mine, cookie).andExpect(COOKIE_CLEARED);
        logout(mine, cookie).andExpect(COOKIE_CLEARED);
    }

    @Test
    @DisplayName("비밀번호를 바꾸면 쿠키는 쓸 수 없게 되고, 뒤이은 로그아웃이 지운다")
    void passwordChangeThenLogoutClearsCookie() throws Exception {
        MvcResult mine = signUp();
        String cookie = refreshCookieOf(mine);

        mvc.perform(patch("/api/v1/users/me/password")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenOf(mine))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"hunter2hunter2\",\"newPassword\":\"hunter3hunter3\"}"))
                .andExpect(status().isNoContent()).andExpect(COOKIE_UNTOUCHED);

        refresh(cookie).andExpect(status().isUnauthorized());
        logout(mine, cookie).andExpect(COOKIE_CLEARED);
    }

    @Test
    @DisplayName("탈퇴하면 쿠키는 쓸 수 없게 되고, 다음에 앱을 열 때의 재발급이 지운다")
    void withdrawalThenRefreshClearsCookie() throws Exception {
        MvcResult mine = signUp();

        mvc.perform(delete("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenOf(mine))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"password\":\"hunter2hunter2\"}"))
                .andExpect(status().isNoContent()).andExpect(COOKIE_UNTOUCHED);

        refresh(refreshCookieOf(mine)).andExpect(status().isUnauthorized()).andExpect(COOKIE_CLEARED);
    }

    private ResultActions logout(MvcResult who, String cookie) throws Exception {
        return mvc.perform(post("/api/v1/auth/logout")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenOf(who))
                        .cookie(new Cookie("refreshToken", cookie)))
                .andExpect(status().isNoContent());
    }

    private ResultActions refresh(String cookie) throws Exception {
        return mvc.perform(post("/api/v1/auth/refresh").cookie(new Cookie("refreshToken", cookie)));
    }

    @Test
    @DisplayName("발급한 액세스 토큰으로 보호된 경로에 접근할 수 있다")
    void accessTokenWorks() throws Exception {
        MvcResult signUpResult = signUp();
        mvc.perform(get("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenOf(signUpResult)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(email));
    }

    @Test
    @DisplayName("가입 시 리프레시 토큰 행이 생긴다")
    void refreshTokenPersisted() throws Exception {
        long before = refreshTokenRepository.count();
        signUp();
        assertEquals(before + 1, refreshTokenRepository.count());
    }
}
