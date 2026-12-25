package com.fitness.backend.workout.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.service.AuthService;
import com.jayway.jsonpath.JsonPath;
import jakarta.persistence.EntityManager;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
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
 * 카드 안 세트의 순서는 어느 조회에서나 저장 순서다(결정 기록 D-28). 세트를 지운 뒤 더해도, 예전 규칙으로 번호가 겹치거나
 * 뒤집힌 채 저장된 세트가 있어도 상세·직전 기록·종목 기록이 같은 순서를 준다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class SetOrderApiTest {

    @Autowired MockMvc mvc;
    @Autowired AuthService authService;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;
    @Autowired Clock clock;

    private String me;
    private long bench;
    private long session;

    @BeforeEach
    void setUp() throws Exception {
        String email = "so" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        me = "Bearer " + authService.signUp(email, "hunter2hunter2", "민석").tokens().accessToken();
        bench = jdbc.queryForObject(
                "select id from exercises where owner_id is null and name_ko = '바벨 벤치프레스'", Long.class);
        String body = mvc.perform(post("/api/v1/workout-sessions").header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"performedOn\":\"" + LocalDate.now(clock).minusDays(1) + "\"}"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        session = ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    @Test
    @DisplayName("가운데 세트 하나를 지우고 더하면 새 번호는 5 — 남은 번호와 겹치지 않는다")
    void deleteOne() throws Exception {
        add(40, 1);
        long second = add(50, 1);
        add(60, 1);
        add(70, 1);
        remove(second);
        add(80, 1);

        assertThat(setNos()).containsExactly(1, 3, 4, 5);
        assertSameOrderEverywhere(40, 60, 70, 80);
    }

    @Test
    @DisplayName("가운데 세트 둘을 지우고 더해도 새 세트가 맨 뒤 — 직전 기록·종목 기록에서 앞으로 끼어들지 않는다")
    void deleteTwo() throws Exception {
        add(40, 1);
        long second = add(50, 1);
        long third = add(60, 1);
        add(70, 1);
        remove(second);
        remove(third);
        add(80, 1);

        assertThat(setNos()).containsExactly(1, 4, 5);
        assertSameOrderEverywhere(40, 70, 80);
    }

    @Test
    @DisplayName("예전에 번호가 겹친 채, 저장 시각까지 같은 세트는 저장한 차례(id)로")
    void oldDuplicateSameTime() throws Exception {
        long first = add(40, 1);
        long second = add(70, 1);
        long third = add(80, 1);
        overwrite(first, 1);
        overwrite(second, 4);
        overwrite(third, 4);

        assertSameOrderEverywhere(40, 70, 80);
    }

    @Test
    @DisplayName("예전에 번호가 뒤집힌 세트도 저장 순서로 — DB의 번호는 고치지 않는다")
    void oldInversionSameTime() throws Exception {
        long first = add(40, 1);
        long second = add(70, 1);
        long third = add(80, 1);
        overwrite(first, 1);
        overwrite(second, 4);
        overwrite(third, 3);

        assertSameOrderEverywhere(40, 70, 80);
        assertThat(setNos()).containsExactly(1, 4, 3);
    }

    @Test
    @DisplayName("세트별 강도 — 같은 종목을 두 회차에 하면 1회차 세트가 모두 앞이고, 회차 안은 저장 순서")
    void intensityKeepsRounds() throws Exception {
        add(60, 1);
        long dropped = add(61, 1);
        add(62, 1);
        add(40, 2);
        add(42, 2);
        remove(dropped);
        add(64, 1);
        add(20, 0);

        assertThat(weights("/api/v1/stats/session-intensity/" + session, "$.exercises[0].sets[*].weightKg"))
                .containsExactly(60, 62, 64, 40, 42);
    }

    // ── 도우미

    private void assertSameOrderEverywhere(Integer... weights) throws Exception {
        assertThat(weights("/api/v1/workout-sessions/" + session, "$.exercises[0].sets[*].weightKg"))
                .as("상세").containsExactly(weights);
        assertThat(weights("/api/v1/exercises/" + bench + "/last-performance", "$.sets[*].weightKg"))
                .as("직전 기록").containsExactly(weights);
        assertThat(weights("/api/v1/exercises/" + bench + "/history", "$.content[0].sets[*].weightKg"))
                .as("종목 기록").containsExactly(weights);
        assertThat(weights("/api/v1/stats/session-intensity/" + session, "$.exercises[0].sets[*].weightKg"))
                .as("세트별 강도").containsExactly(weights);
    }

    private List<Integer> weights(String path, String jsonPath) throws Exception {
        String body = mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        List<Number> found = JsonPath.read(body, jsonPath);
        return found.stream().map(Number::intValue).toList();
    }

    private long add(int weight, int round) throws Exception {
        String body = mvc.perform(post("/api/v1/workout-sessions/" + session + "/sets")
                        .header(HttpHeaders.AUTHORIZATION, me).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + bench
                                + ",\"weightKg\":" + weight + ",\"reps\":8,\"round\":" + round + "}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private void remove(long setId) throws Exception {
        mvc.perform(delete("/api/v1/workout-sessions/" + session + "/sets/" + setId)
                        .header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().isNoContent());
    }

    /** 예전 규칙으로 저장된 모양을 만든다 — 번호를 바꾸고 저장 시각을 모두 같게 */
    private void overwrite(long setId, int setNo) {
        em.flush();
        jdbc.update("update workout_sets set set_no = ?, recorded_at = now() - interval '1 day' where id = ?", setNo,
                setId);
        em.clear();
    }

    private List<Integer> setNos() {
        em.flush();
        return jdbc.queryForList("select set_no from workout_sets where session_id = ? order by recorded_at, id",
                Integer.class, session);
    }
}
