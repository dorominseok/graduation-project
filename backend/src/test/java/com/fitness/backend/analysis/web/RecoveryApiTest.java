package com.fitness.backend.analysis.web;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.service.AuthService;
import com.jayway.jsonpath.JsonPath;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.ResultMatcher;
import org.springframework.test.web.servlet.result.JsonPathResultMatchers;
import org.springframework.transaction.annotation.Transactional;

/**
 * 회복 상태 API(결정 기록 D-27). 피로 %의 계산과 경계는 {@code RecoveryEvaluationTest}가 덮고, 여기서는 기록이 판정에 제대로
 * 들어가는지(운동 시각·워밍업·사용자·4주 범위)와 응답 모양을 본다. 루틴 제외의 경우 나누기는 {@code RoutineExclusionTest}가 덮는다.
 * 설정은 기본값(회복 48시간, 루틴 기준 30%).
 *
 * <p>세트의 저장 시각을 "지금부터 몇 시간 전"으로 고쳐 넣는다 — 시험을 돌리는 시각에 따라 결과가 달라지지 않게. 피로 %는 반올림이
 * 갈리는 값(x.5)을 피한 시간으로 고른다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class RecoveryApiTest {

    private static final String[] ORDER = {
            "CHEST", "BACK", "DELT_FRONT", "DELT_REAR", "TRICEPS", "BICEPS",
            "QUADS", "POSTERIOR", "CORE", "CALVES", "FOREARMS", "NECK_FRONT", "NECK_REAR"};

    @Autowired MockMvc mvc;
    @Autowired AuthService authService;
    @Autowired JdbcTemplate jdbc;
    @Autowired Clock clock;

    private String bearer;
    private LocalDate today;

    @BeforeEach
    void setUp() {
        bearer = signUp();
        today = LocalDate.now(clock);
    }

    @Test
    @DisplayName("기록이 없으면 13개 부위가 모두 피로 0, 회복됨으로 순서대로 온다")
    void noRecords() throws Exception {
        recovery()
                .andExpect(jsonPath("$.date").value(today.toString()))
                .andExpect(jsonPath("$.recoveryHours").value(48))
                .andExpect(jsonPath("$.routineThresholdPct").value(30))
                .andExpect(jsonPath("$.muscles", hasSize(13)))
                .andExpect(jsonPath("$.muscles[*].key", contains(ORDER)))
                .andExpect(jsonPath("$.muscles[*].state", everyItem(is("RECOVERED"))))
                .andExpect(jsonPath("$.muscles[*].fatiguePct", everyItem(is(0))))
                .andExpect(jsonPath("$.muscles[*].trainedAt", everyItem(nullValue())))
                .andExpect(jsonPath("$.muscles[*].lastTrainedOn", everyItem(nullValue())))
                .andExpect(jsonPath("$.muscles[*].routineExcluded", everyItem(is(false))))
                .andExpect(jsonPath("$.muscles[*].routineExclusionReason", everyItem(nullValue())))
                .andExpect(jsonPath("$.muscles[9].judged").value(false));
    }

    @Test
    @DisplayName("마지막 운동 시각부터 48시간 동안 피로가 준다 — 워밍업·4주 밖·다른 사용자의 기록은 세지 않는다")
    void fatigueFromRecords() throws Exception {
        train(bearer, 5, exerciseIdOf("바벨 벤치프레스"), 6, false);       // 가슴: 5시간 전 → 90%
        train(bearer, 20, exerciseIdOf("바벨 컬"), 3, false);             // 이두: 20시간 전 → 58%
        train(bearer, 20, exerciseIdOf("바벨 컬"), 4, true);              //       + 워밍업 4
        train(bearer, 40, exerciseIdOf("친업"), 10, false);               // 등: 40시간 전 → 17%
        train(bearer, 50, exerciseIdOf("루마니안 데드리프트"), 5, false);  // 뒤허벅지: 50시간 전 → 0%
        train(bearer, 28 * 24, exerciseIdOf("바벨 스쿼트"), 5, false);    // 앞허벅지: 4주 밖

        String other = signUp();
        train(other, 1, exerciseIdOf("루마니안 데드리프트"), 9, false);

        recovery()
                .andExpect(muscle("CHEST", "fatiguePct").value(90))
                .andExpect(muscle("CHEST", "state").value("HIGH"))
                .andExpect(muscle("CHEST", "recentSets").value(6))
                .andExpect(muscle("CHEST", "trainedAt").value(notNullValue()))
                .andExpect(muscle("CHEST", "recoveredAt").value(notNullValue()))
                .andExpect(muscle("BICEPS", "fatiguePct").value(58))
                .andExpect(muscle("BICEPS", "state").value("MEDIUM"))
                .andExpect(muscle("BICEPS", "recentSets").value(3))
                .andExpect(muscle("BACK", "fatiguePct").value(17))
                .andExpect(muscle("BACK", "state").value("LOW"))
                .andExpect(muscle("POSTERIOR", "fatiguePct").value(0))
                .andExpect(muscle("POSTERIOR", "state").value("RECOVERED"))
                .andExpect(muscle("POSTERIOR", "trainedAt").value(nullValue()))
                .andExpect(muscle("POSTERIOR", "recentSets").value(0))
                .andExpect(muscle("POSTERIOR", "lastTrainedOn").value(notNullValue()))
                .andExpect(muscle("QUADS", "state").value("RECOVERED"))
                .andExpect(muscle("DELT_FRONT", "state").value("RECOVERED"));

        String body = recovery().andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        Object quadsLast = ((List<?>) JsonPath.read(body, "$.muscles[?(@.key=='QUADS')].lastTrainedOn")).get(0);
        assertNull(quadsLast, "4주(28일) 밖의 기록은 마지막 운동일로 잡지 않는다");
    }

    @Test
    @DisplayName("오늘 루틴에서 빠지는 부위와 이유 — 피로 30% 이상인 부위의 묶음은 회복된 부위까지, 코어·종아리는 그 부위만")
    void routineExclusion() throws Exception {
        train(bearer, 20, exerciseIdOf("바벨 벤치프레스"), 4, false);   // 가슴: 58%
        train(bearer, 40, exerciseIdOf("케이블 푸시다운"), 3, false);    // 삼두: 17% — 기준 아래
        train(bearer, 40, exerciseIdOf("친업"), 4, false);              // 등: 17% — 당기기는 기준 이상인 부위가 없다
        train(bearer, 2, exerciseIdOf("케이블 크런치"), 3, false);       // 코어: 96%
        train(bearer, 2, exerciseIdOf("스탠딩 카프레이즈"), 3, false);   // 종아리 — 루틴이 고르지 않는 부위

        recovery()
                .andExpect(muscle("CHEST", "routineExcluded").value(true))
                .andExpect(muscle("CHEST", "routineExclusionReason").value("SELF_RECOVERING"))
                .andExpect(muscle("CHEST", "routineExcludedBy", hasSize(0)))
                // 삼두는 피로가 기준 아래고 어깨 전·측면은 기록이 없지만, 가슴과 같은 밀기 묶음이라 같이 빠진다
                .andExpect(muscle("TRICEPS", "state").value("LOW"))
                .andExpect(muscle("TRICEPS", "routineExcluded").value(true))
                .andExpect(muscle("TRICEPS", "routineExclusionReason").value("BUNDLE_RECOVERING"))
                .andExpect(muscle("TRICEPS", "routineExcludedBy", contains("CHEST")))
                .andExpect(muscle("DELT_FRONT", "state").value("RECOVERED"))
                .andExpect(muscle("DELT_FRONT", "routineExclusionReason").value("BUNDLE_RECOVERING"))
                .andExpect(muscle("DELT_FRONT", "routineExcludedBy", contains("CHEST")))
                .andExpect(muscle("BACK", "state").value("LOW"))
                .andExpect(muscle("BACK", "routineExcluded").value(false))
                .andExpect(muscle("BACK", "routineExclusionReason").value(nullValue()))
                .andExpect(muscle("BICEPS", "routineExcluded").value(false))
                .andExpect(muscle("QUADS", "routineExcluded").value(false))
                .andExpect(muscle("CORE", "routineExclusionReason").value("SELF_RECOVERING"))
                // 종아리는 피로가 남아도 빠진다고 하지 않는다
                .andExpect(muscle("CALVES", "state").value("HIGH"))
                .andExpect(muscle("CALVES", "routineExcluded").value(false))
                .andExpect(muscle("CALVES", "routineExclusionReason").value(nullValue()));
    }

    @Test
    @DisplayName("루틴 기준은 피로 30% — 33시간 전(31%)은 빠지고 35시간 전(27%)은 빠지지 않는다")
    void thresholdBoundary() throws Exception {
        train(bearer, 33, exerciseIdOf("바벨 벤치프레스"), 3, false);
        recovery()
                .andExpect(muscle("CHEST", "fatiguePct").value(31))
                .andExpect(muscle("CHEST", "routineExcluded").value(true));

        bearer = signUp();
        train(bearer, 35, exerciseIdOf("바벨 벤치프레스"), 3, false);
        recovery()
                .andExpect(muscle("CHEST", "fatiguePct").value(27))
                .andExpect(muscle("CHEST", "routineExcluded").value(false));
    }

    @Test
    @DisplayName("로그인하지 않으면 401")
    void requiresAuth() throws Exception {
        mvc.perform(get("/api/v1/analysis/recovery")).andExpect(status().isUnauthorized());
    }

    private ResultActions recovery() throws Exception {
        return mvc.perform(get("/api/v1/analysis/recovery").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk());
    }

    private static JsonPathResultMatchers muscle(String key, String field) {
        return jsonPath("$.muscles[" + Arrays.asList(ORDER).indexOf(key) + "]." + field);
    }

    private static ResultMatcher muscle(String key, String field, org.hamcrest.Matcher<?> matcher) {
        return jsonPath("$.muscles[" + Arrays.asList(ORDER).indexOf(key) + "]." + field, matcher);
    }

    private String signUp() {
        String email = "rc" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        return "Bearer " + authService.signUp(email, "hunter2hunter2", "민석").tokens().accessToken();
    }

    /** 지금부터 {@code hoursAgo}시간 전에 그 자리에서 체크한 세트처럼 넣는다 — 그 시각의 날짜로 기록을 열고 저장 시각을 고친다 */
    private void train(String auth, double hoursAgo, long exerciseId, int count, boolean warmup) throws Exception {
        OffsetDateTime at = OffsetDateTime.now(clock).minusMinutes(Math.round(hoursAgo * 60));
        LocalDate day = at.atZoneSameInstant(clock.getZone()).toLocalDate();
        String body = mvc.perform(post("/api/v1/workout-sessions")
                        .header(HttpHeaders.AUTHORIZATION, auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"performedOn\":\"" + day + "\"}"))
                .andExpect(status().is2xxSuccessful())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        long session = ((Number) JsonPath.read(body, "$.id")).longValue();
        for (int i = 0; i < count; i++) {
            mvc.perform(post("/api/v1/workout-sessions/" + session + "/sets")
                            .header(HttpHeaders.AUTHORIZATION, auth)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + exerciseId
                                    + ",\"weightKg\":40.0,\"reps\":10,\"isWarmup\":" + warmup + "}"))
                    .andExpect(status().isCreated());
        }
        // 방금 넣은 세트만(저장 시각이 아직 지금이다) 그 시각으로
        jdbc.update("update workout_sets set recorded_at = ? where session_id = ? and exercise_id = ? and recorded_at > ?",
                at, session, exerciseId, at);
    }

    private long exerciseIdOf(String nameKo) throws Exception {
        String body = mvc.perform(get("/api/v1/exercises").param("q", nameKo).param("size", "100"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        Matcher matcher = Pattern.compile("\"id\":([0-9]+),\"nameKo\":\"" + Pattern.quote(nameKo) + "\"")
                .matcher(body);
        if (!matcher.find()) {
            throw new IllegalStateException(nameKo + " 종목이 시드에 없다");
        }
        return Long.parseLong(matcher.group(1));
    }
}
