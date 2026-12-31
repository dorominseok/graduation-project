package com.fitness.backend.workout.web;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.service.AuthService;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

/**
 * 종목별 개인 기록 — 직전 수행(프리필)과 날짜별 기록.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class LastPerformanceApiTest {

    @Autowired MockMvc mvc;
    @Autowired AuthService authService;

    private String bearer;
    private long benchPress;

    @BeforeEach
    void setUp() throws Exception {
        String email = "u" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        bearer = "Bearer " + authService.signUp(email, "hunter2hunter2", "민석").tokens().accessToken();
        benchPress = exerciseIdOf("바벨 벤치프레스");
    }

    @Test
    @DisplayName("직전 수행 기록을 세트째로 준다 — 워밍업도 담고 구분만 한다")
    void returnsLastPerformedSets() throws Exception {
        long sessionId = openDay(LocalDate.now().minusDays(1));
        postSet(sessionId, set(benchPress, "60.0", 12, true)).andExpect(status().isCreated());
        postSet(sessionId, set(benchPress, "70.0", 10, false)).andExpect(status().isCreated());

        mvc.perform(get("/api/v1/exercises/" + benchPress + "/last-performance")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.exerciseName").value("바벨 벤치프레스"))
                // 종목 조회를 한 번 더 하지 않도록 measureType을 함께 준다.
                .andExpect(jsonPath("$.measureType").value("WEIGHT_REPS"))
                .andExpect(jsonPath("$.sessionId").value(sessionId))
                .andExpect(jsonPath("$.sets.length()").value(2))
                .andExpect(jsonPath("$.sets[0].isWarmup").value(true))
                .andExpect(jsonPath("$.sets[1].weightKg").value(70.0))
                // 새 기록에 채워 넣을 참조값이라 세트 id는 담지 않는다.
                .andExpect(jsonPath("$.sets[0].id").doesNotExist());
    }

    @Test
    @DisplayName("세트마다 적용되는 RIR을 준다 — 모르면 null이고 0과 다르다. 적은 값인지 실패로 표시했는지는 주지 않는다")
    void effectiveRirOfLastSets() throws Exception {
        long sessionId = openDay(LocalDate.now().minusDays(1));
        rirSets(sessionId, benchPress, 1);

        expectRir("/last-performance", "$.sets", benchPress);
        expectRir("/history", "$.content[0].sets", benchPress);
    }

    @Test
    @DisplayName("GTG와 시간 종목의 RIR은 없다. 여러 회차면 직전 기록은 마지막 회차의 것만 준다")
    void effectiveRirByRoundAndMeasure() throws Exception {
        long sessionId = openDay(LocalDate.now().minusDays(1));
        postSet(sessionId, rirSet(benchPress, 1, "\"manualRir\":4")).andExpect(status().isCreated());
        rirSets(sessionId, benchPress, 2);
        postSet(sessionId, rirSet(benchPress, 0, "\"manualRir\":1")).andExpect(status().isCreated());
        long plank = exerciseIdOf("플랭크");
        postSet(sessionId, "{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + plank
                + ",\"durationSec\":60,\"manualRir\":1}").andExpect(status().isCreated());

        expectRir("/last-performance", "$.sets", benchPress);
        record(benchPress, "/last-performance?gtg=true").andExpect(jsonPath("$.sets[*].effectiveRir", contains(nullValue())));
        record(plank, "/last-performance").andExpect(jsonPath("$.sets[*].effectiveRir", contains(nullValue())));
        record(plank, "/history").andExpect(jsonPath("$.content[0].sets[*].effectiveRir", contains(nullValue())));
        record(benchPress, "/history").andExpect(jsonPath("$.content[0].sets[0].effectiveRir").value(4))
                .andExpect(jsonPath("$.content[0].sets[-1].round").value(0))
                .andExpect(jsonPath("$.content[0].sets[-1].effectiveRir").value(nullValue()));
    }

    /** 워밍업, 2, 적지 않음, 직접 0, 4, 실패로 표시(적어 둔 3은 적용되지 않음), 표시하지 않은 예전 실패 */
    private void rirSets(long sessionId, long exerciseId, int round) throws Exception {
        for (String fields : new String[] {"\"isWarmup\":true,\"manualRir\":3", "\"manualRir\":2", "\"manualRir\":null",
                "\"manualRir\":0", "\"manualRir\":4", "\"targetReps\":12,\"toFailure\":true,\"manualRir\":3",
                "\"targetReps\":12"}) {
            postSet(sessionId, rirSet(exerciseId, round, fields)).andExpect(status().isCreated());
        }
    }

    private void expectRir(String path, String sets, long exerciseId) throws Exception {
        record(exerciseId, path).andExpect(status().isOk())
                .andExpect(jsonPath(sets + "[*].effectiveRir", contains(nullValue(), is(2), nullValue(), is(0), is(4), is(0),
                        nullValue())))
                .andExpect(jsonPath(sets + "[*].manualRir").isEmpty())
                .andExpect(jsonPath(sets + "[*].toFailure").isEmpty());
    }

    private String rirSet(long exerciseId, int round, String fields) {
        return "{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + exerciseId
                + ",\"weightKg\":60,\"reps\":10,\"round\":" + round + "," + fields + "}";
    }

    private ResultActions record(long exerciseId, String path) throws Exception {
        return mvc.perform(get("/api/v1/exercises/" + exerciseId + path)
                .header(HttpHeaders.AUTHORIZATION, bearer));
    }

    @Test
    @DisplayName("처음 하는 종목이면 204다 — 오류가 아니라 정상 상태다")
    void noRecordIsNoContent() throws Exception {
        mvc.perform(get("/api/v1/exercises/" + benchPress + "/last-performance")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("오늘 기록은 직전 기록이 아니다 — 프리필은 지난번에 한 것을 채운다")
    void todayIsNotCounted() throws Exception {
        long sessionId = openDay(LocalDate.now());
        postSet(sessionId, set(benchPress, "70.0", 10, false)).andExpect(status().isCreated());

        mvc.perform(get("/api/v1/exercises/" + benchPress + "/last-performance")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("나중에 입력한 과거 기록이 직전 기록을 밀어내지 않는다 — 저장 시각이 아니라 운동 날짜로 고른다")
    void backfillDoesNotOverrideNewerSession() throws Exception {
        // 이틀 전 운동을 먼저 기록한다.
        long recent = openDay(LocalDate.now().minusDays(2));
        postSet(recent, set(benchPress, "80.0", 5, false)).andExpect(status().isCreated());

        // 그 뒤에 일주일 전 운동을 사후 입력한다. 저장 시각은 이쪽이 더 최근이다.
        long past = openDay(LocalDate.now().minusDays(7));
        postSet(past, set(benchPress, "50.0", 15, false)).andExpect(status().isCreated());

        mvc.perform(get("/api/v1/exercises/" + benchPress + "/last-performance")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sessionId").value(recent))
                .andExpect(jsonPath("$.sets[0].weightKg").value(80.0));
    }

    @Test
    @DisplayName("남의 기록은 보이지 않는다")
    void othersRecordIsNotVisible() throws Exception {
        long sessionId = openDay(LocalDate.now().minusDays(1));
        postSet(sessionId, set(benchPress, "70.0", 10, false)).andExpect(status().isCreated());

        String other = "Bearer " + authService
                .signUp("o" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "hunter2hunter2", "타인")
                .tokens().accessToken();

        mvc.perform(get("/api/v1/exercises/" + benchPress + "/last-performance")
                        .header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("없는 종목이면 404다")
    void unknownExerciseIsNotFound() throws Exception {
        mvc.perform(get("/api/v1/exercises/999999/last-performance")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    @DisplayName("프리필은 로그인이 필요하다 — 종목 목록과 달리 개인 기록이다")
    void requiresAuth() throws Exception {
        mvc.perform(get("/api/v1/exercises/" + benchPress + "/last-performance"))
                .andExpect(status().isUnauthorized());
    }

    // ── 날짜별 기록

    @Test
    @DisplayName("종목 기록은 그 종목을 한 날마다 그날 세트를 준다 — 오늘 포함, 최신순, 다른 종목 세트는 빠진다")
    void historyByDay() throws Exception {
        long squat = exerciseIdOf("바벨 스쿼트");
        long older = openDay(LocalDate.now().minusDays(7));
        postSet(older, set(benchPress, "50.0", 15, false)).andExpect(status().isCreated());
        long today = openDay(LocalDate.now());
        postSet(today, set(benchPress, "60.0", 12, true)).andExpect(status().isCreated());
        postSet(today, set(benchPress, "70.0", 10, false)).andExpect(status().isCreated());
        postSet(today, set(squat, "80.0", 8, false)).andExpect(status().isCreated());
        long squatOnly = openDay(LocalDate.now().minusDays(3));
        postSet(squatOnly, set(squat, "80.0", 8, false)).andExpect(status().isCreated());

        mvc.perform(get("/api/v1/exercises/" + benchPress + "/history")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(2))
                .andExpect(jsonPath("$.content[0].sessionId").value(today))
                .andExpect(jsonPath("$.content[0].performedOn").value(LocalDate.now().toString()))
                .andExpect(jsonPath("$.content[0].sets.length()").value(2))
                .andExpect(jsonPath("$.content[0].sets[0].isWarmup").value(true))
                .andExpect(jsonPath("$.content[0].sets[1].weightKg").value(70.0))
                .andExpect(jsonPath("$.content[1].sessionId").value(older))
                .andExpect(jsonPath("$.page.totalElements").value(2));
    }

    @Test
    @DisplayName("종목 기록은 페이지로 나눠 준다 — 상세는 최근 3일만, 더보기는 이어서")
    void historyPages() throws Exception {
        for (int daysAgo = 1; daysAgo <= 4; daysAgo++) {
            long sessionId = openDay(LocalDate.now().minusDays(daysAgo));
            postSet(sessionId, set(benchPress, String.valueOf(60 + daysAgo), 10, false)).andExpect(status().isCreated());
        }

        mvc.perform(get("/api/v1/exercises/" + benchPress + "/history").param("size", "3")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(jsonPath("$.content.length()").value(3))
                .andExpect(jsonPath("$.content[0].sets[0].weightKg").value(61.0))
                .andExpect(jsonPath("$.page.totalElements").value(4))
                .andExpect(jsonPath("$.page.totalPages").value(2));
        mvc.perform(get("/api/v1/exercises/" + benchPress + "/history").param("size", "3").param("page", "1")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.content[0].sets[0].weightKg").value(64.0));
    }

    @Test
    @DisplayName("종목 기록 — 기록이 없으면 빈 페이지, 남의 기록은 안 보이고, 없는 종목은 404, 한 번에 50일까지")
    void historyEdges() throws Exception {
        long sessionId = openDay(LocalDate.now().minusDays(1));
        postSet(sessionId, set(benchPress, "70.0", 10, false)).andExpect(status().isCreated());
        String other = "Bearer " + authService
                .signUp("o" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "hunter2hunter2", "타인")
                .tokens().accessToken();

        mvc.perform(get("/api/v1/exercises/" + benchPress + "/history").header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(0));
        mvc.perform(get("/api/v1/exercises/999999/history").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/exercises/" + benchPress + "/history").param("size", "51")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/exercises/" + benchPress + "/history"))
                .andExpect(status().isUnauthorized());
    }

    // ── 헬퍼

    private long openDay(LocalDate performedOn) throws Exception {
        String body = mvc.perform(post("/api/v1/workout-sessions")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"performedOn\":\"" + performedOn + "\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return firstId(body);
    }

    private ResultActions postSet(long sessionId, String body) throws Exception {
        return mvc.perform(post("/api/v1/workout-sessions/" + sessionId + "/sets")
                .header(HttpHeaders.AUTHORIZATION, bearer)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    private String set(long exerciseId, String weightKg, int reps, boolean warmup) {
        return "{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + exerciseId
                + ",\"weightKg\":" + weightKg + ",\"reps\":" + reps + ",\"isWarmup\":" + warmup + "}";
    }

    private long exerciseIdOf(String nameKo) throws Exception {
        String body = mvc.perform(get("/api/v1/exercises").param("q", nameKo).param("size", "100"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        Matcher matcher = Pattern.compile("\"id\":(\\d+),\"nameKo\":\"" + Pattern.quote(nameKo) + "\"")
                .matcher(body);
        if (!matcher.find()) {
            throw new IllegalStateException(nameKo + " 종목이 시드에 없다");
        }
        return Long.parseLong(matcher.group(1));
    }

    private static long firstId(String json) {
        Matcher matcher = Pattern.compile("\"id\":(\\d+)").matcher(json);
        if (!matcher.find()) {
            throw new IllegalStateException("id를 찾을 수 없다: " + json);
        }
        return Long.parseLong(matcher.group(1));
    }
}
