package com.fitness.backend.workout.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.service.AuthService;
import com.jayway.jsonpath.JsonPath;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.UUID;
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
import org.springframework.transaction.annotation.Transactional;

/**
 * 몸무게(V25, 결정 기록 D-26). 맨몸·중량 맨몸·어시스트 종목의 세트는 그때 몸무게를 담고, 어시스트 머신의 무게 칸은 보조 무게다.
 * 프로필은 마지막으로 적은 몸무게를 기억한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class BodyWeightApiTest {

    @Autowired MockMvc mvc;
    @Autowired AuthService authService;
    @Autowired JdbcTemplate jdbc;
    @Autowired Clock clock;

    private String me;
    private long dips;
    private long bench;
    private long assistedPullUp;

    @BeforeEach
    void setUp() {
        me = signUp();
        dips = builtinId("평행봉 딥스");
        bench = builtinId("바벨 벤치프레스");
        assistedPullUp = builtinId("어시스트 풀업 머신");
    }

    @Test
    @DisplayName("프로필은 마지막 몸무게를 기억한다 — 닉네임만 고쳐도 그대로, 20~300kg 밖은 400")
    void profileRemembersBodyWeight() throws Exception {
        mvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bodyWeightKg").doesNotExist());

        patchMe("{\"bodyWeightKg\":72.5}").andExpect(status().isOk()).andExpect(jsonPath("$.bodyWeightKg").value(72.5));
        patchMe("{\"nickname\":\"새이름\"}").andExpect(status().isOk()).andExpect(jsonPath("$.bodyWeightKg").value(72.5));
        patchMe("{\"bodyWeightKg\":10}").andExpect(status().isBadRequest());
        patchMe("{\"bodyWeightKg\":301}").andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("맨몸 종목의 세트는 몸무게를 담고, 중량 종목에 온 몸무게는 버린다")
    void bodyWeightOnlyForBodyweightTypes() throws Exception {
        long session = openDay(LocalDate.now(clock).minusDays(1));
        addSet(session, dips, null, 10, 72)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.weightKg").doesNotExist())
                .andExpect(jsonPath("$.bodyWeightKg").value(72));
        addSet(session, bench, 60, 10, 72)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.bodyWeightKg").doesNotExist());

        String body = session(session);
        assertThat(((Number) JsonPath.read(body, "$.exercises[0].sets[0].bodyWeightKg")).doubleValue()).isEqualTo(72.0);
        assertThat((Object) JsonPath.read(body, "$.exercises[1].sets[0].bodyWeightKg")).isNull();
    }

    @Test
    @DisplayName("어시스트 머신은 보조 무게 + 횟수 — 보조 무게는 비워도 되고, 몸무게를 함께 담는다")
    void assistedMachine() throws Exception {
        mvc.perform(get("/api/v1/exercises/" + assistedPullUp).header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.measureType").value("ASSISTED_BODYWEIGHT"));

        long session = openDay(LocalDate.now(clock).minusDays(1));
        addSet(session, assistedPullUp, 20, 8, 72)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.weightKg").value(20))
                .andExpect(jsonPath("$.bodyWeightKg").value(72));
        addSet(session, assistedPullUp, null, 6, null)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.weightKg").doesNotExist());

        mvc.perform(get("/api/v1/exercises/" + assistedPullUp + "/last-performance").header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sets[0].weightKg").value(20))
                .andExpect(jsonPath("$.sets[0].bodyWeightKg").value(72));
    }

    @Test
    @DisplayName("세트의 몸무게를 고친다 — 다른 값은 그대로, 중량 종목은 받지 않는다")
    void updateBodyWeight() throws Exception {
        long session = openDay(LocalDate.now(clock).minusDays(1));
        long dipSet = idOf(addSet(session, dips, null, 10, null).andExpect(status().isCreated()));
        long benchSet = idOf(addSet(session, bench, 60, 10, null).andExpect(status().isCreated()));

        patchSet(session, dipSet, "{\"bodyWeightKg\":70}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bodyWeightKg").value(70))
                .andExpect(jsonPath("$.reps").value(10));
        patchSet(session, benchSet, "{\"bodyWeightKg\":70}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bodyWeightKg").doesNotExist());
        patchSet(session, dipSet, "{\"bodyWeightKg\":10}").andExpect(status().isBadRequest());
    }

    // ── 도우미

    private String signUp() {
        String email = "bw" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        return "Bearer " + authService.signUp(email, "hunter2hunter2", "민석").tokens().accessToken();
    }

    private long builtinId(String name) {
        return jdbc.queryForObject("select id from exercises where owner_id is null and name_ko = ?", Long.class, name);
    }

    private org.springframework.test.web.servlet.ResultActions patchMe(String json) throws Exception {
        return mvc.perform(patch("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, me)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private long openDay(LocalDate day) throws Exception {
        String body = mvc.perform(post("/api/v1/workout-sessions").header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"performedOn\":\"" + day + "\"}"))
                .andExpect(status().is2xxSuccessful())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private org.springframework.test.web.servlet.ResultActions addSet(long session, long exerciseId, Integer weight,
                                                                      int reps, Integer bodyWeight) throws Exception {
        String json = "{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + exerciseId
                + (weight == null ? "" : ",\"weightKg\":" + weight) + ",\"reps\":" + reps
                + (bodyWeight == null ? "" : ",\"bodyWeightKg\":" + bodyWeight) + "}";
        return mvc.perform(post("/api/v1/workout-sessions/" + session + "/sets").header(HttpHeaders.AUTHORIZATION, me)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private org.springframework.test.web.servlet.ResultActions patchSet(long session, long setId, String json)
            throws Exception {
        return mvc.perform(patch("/api/v1/workout-sessions/" + session + "/sets/" + setId)
                .header(HttpHeaders.AUTHORIZATION, me)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static long idOf(org.springframework.test.web.servlet.ResultActions result) throws Exception {
        String body = result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private String session(long session) throws Exception {
        return mvc.perform(get("/api/v1/workout-sessions/" + session).header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }
}
