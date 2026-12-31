package com.fitness.backend.workout.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.service.AuthService;
import com.jayway.jsonpath.JsonPath;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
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
 * 종목 기록의 회차(결정 기록 D-34). 하루에 같은 종목을 여러 회차나 GTG로 했으면 세트마다 어느 회차인지 주고, 순서는 기록
 * 상세처럼 회차 순에 GTG가 맨 뒤다. 직전 기록(미리 채우기)의 응답은 그대로다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@SuppressWarnings("unchecked")
class ExerciseHistoryRoundApiTest {

    private static final int GTG = 0;

    @Autowired MockMvc mvc;
    @Autowired AuthService authService;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;
    @Autowired EntityManagerFactory emf;
    @Autowired Clock clock;

    private String me;
    private long bench;
    private LocalDate yesterday;

    @BeforeEach
    void setUp() {
        String email = "hr" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        me = "Bearer " + authService.signUp(email, "hunter2hunter2", "민석").tokens().accessToken();
        bench = jdbc.queryForObject(
                "select id from exercises where owner_id is null and name_ko = '바벨 벤치프레스'", Long.class);
        yesterday = LocalDate.now(clock).minusDays(1);
    }

    @Test
    @DisplayName("한 회차만 한 날은 모두 1회차, 저장 순서 그대로")
    void singleRound() throws Exception {
        long day = openDay(yesterday);
        add(day, 60, 1);
        add(day, 62, 1);

        assertThat(history()).containsExactly("1:60", "1:62");
    }

    @Test
    @DisplayName("1·2회차 — 섞어 저장해도 회차끼리 모이고, 회차 안은 저장 순서다. 번호(setNo)는 회차마다 1부터")
    void severalRounds() throws Exception {
        long day = openDay(yesterday);
        add(day, 60, 1);
        add(day, 80, 2);
        add(day, 61, 1);
        add(day, 79, 2);

        assertThat(history()).containsExactly("1:60", "1:61", "2:80", "2:79");
        assertThat((List<Integer>) JsonPath.read(historyJson(), "$.content[0].sets[*].setNo")).containsExactly(1, 2, 1, 2);
    }

    @Test
    @DisplayName("GTG는 먼저 했어도 맨 뒤다 — 기록 상세와 같은 순서")
    void gtgLast() throws Exception {
        long day = openDay(yesterday);
        add(day, 20, GTG);
        add(day, 60, 1);
        add(day, 21, GTG);
        add(day, 80, 2);

        assertThat(history()).containsExactly("1:60", "2:80", "0:20", "0:21");
        assertThat((List<Integer>) JsonPath.read(read("/api/v1/workout-sessions/" + day), "$.exercises[*].round"))
                .containsExactly(1, 2, GTG);
    }

    @Test
    @DisplayName("GTG만 한 날도 나오고 회차는 0이다")
    void gtgOnly() throws Exception {
        add(openDay(yesterday), 20, GTG);

        assertThat(history()).containsExactly("0:20");
    }

    @Test
    @DisplayName("2회차만 있으면 2, 가운데 회차를 지우면 1·3 — 번호를 다시 매기지 않는다")
    void roundNumbersAreKept() throws Exception {
        add(openDay(yesterday), 70, 2);
        assertThat(history()).containsExactly("2:70");

        long day = openDay(yesterday);
        add(day, 60, 1);
        add(day, 80, 3);
        mvc.perform(delete("/api/v1/workout-sessions/" + day + "/exercises/" + bench).param("round", "2")
                        .header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().is2xxSuccessful());
        assertThat(history()).containsExactly("1:60", "3:80");
    }

    @Test
    @DisplayName("워밍업과 실패 세트도 회차와 함께 그대로 나온다")
    void warmupAndFail() throws Exception {
        long day = openDay(yesterday);
        add(day, 40, 1, ",\"isWarmup\":true");
        add(day, 80, 1, ",\"targetReps\":8");
        add(day, 41, 2, ",\"isWarmup\":true");

        String json = historyJson();
        assertThat(history()).containsExactly("1:40", "1:80", "2:41");
        assertThat((List<Boolean>) JsonPath.read(json, "$.content[0].sets[*].isWarmup")).containsExactly(true, false, true);
        assertThat((List<Integer>) JsonPath.read(json, "$.content[0].sets[*].targetReps")).containsExactly(null, 8, null);
    }

    @Test
    @DisplayName("직접 기록한 날에 가져온 일지와 GTG — 가져온 세트는 다음 회차, GTG는 맨 뒤")
    void importedRounds() throws Exception {
        long day = openDay(yesterday);
        add(day, 20, GTG);
        add(day, 60, 1);
        mvc.perform(post("/api/v1/imports").header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"days\":[{\"date\":\"" + yesterday + "\",\"minutes\":30,\"exercises\":[{\"source\":\"벤치\","
                                + "\"exerciseId\":" + bench + ",\"remember\":false,\"sets\":[{\"kind\":\"SET\","
                                + "\"weightKg\":50,\"reps\":10},{\"kind\":\"SET\",\"weightKg\":51,\"reps\":10}]}]}]}"))
                .andExpect(status().isCreated());
        em.clear();

        assertThat(history()).containsExactly("1:60", "2:50", "2:51", "0:20");
    }

    @Test
    @DisplayName("직전 기록의 응답은 그대로다 — 회차를 더하지 않고, 마지막 일반 회차(gtg=true면 GTG)만 준다")
    void lastPerformanceIsUnchanged() throws Exception {
        long day = openDay(yesterday);
        add(day, 20, GTG);
        add(day, 60, 1);
        add(day, 80, 2);

        String last = read("/api/v1/exercises/" + bench + "/last-performance");
        assertThat(((Map<String, Object>) JsonPath.read(last, "$.sets[0]")).keySet()).containsExactlyInAnyOrder(
                "setNo", "weightKg", "reps", "durationSec", "isWarmup", "targetReps", "bodyWeightKg", "effectiveRir");
        assertThat((List<Double>) JsonPath.read(last, "$.sets[*].weightKg")).containsExactly(80.0);
        assertThat((List<Double>) JsonPath.read(
                read("/api/v1/exercises/" + bench + "/last-performance?gtg=true"), "$.sets[*].weightKg")).containsExactly(20.0);
    }

    @Test
    @DisplayName("페이지는 날 단위 그대로 — 회차가 여럿인 날도 하루, GTG만 한 날도 하루. 쿼리 수는 날 수와 상관없다")
    void pagesByDay() throws Exception {
        for (int daysAgo = 1; daysAgo <= 5; daysAgo++) {
            long day = openDay(LocalDate.now(clock).minusDays(daysAgo));
            add(day, 20, GTG);
            if (daysAgo != 3) {
                add(day, 60, 1);
                add(day, 80, 2);
            }
        }
        em.flush();
        em.clear();

        String first = read("/api/v1/exercises/" + bench + "/history?size=3");
        String second = read("/api/v1/exercises/" + bench + "/history?size=3&page=1");
        assertThat((List<String>) JsonPath.read(first, "$.content[*].performedOn")).containsExactly(day(1), day(2), day(3));
        assertThat((List<String>) JsonPath.read(second, "$.content[*].performedOn")).containsExactly(day(4), day(5));
        assertThat((Integer) JsonPath.read(first, "$.page.totalElements")).isEqualTo(5);
        assertThat((List<Integer>) JsonPath.read(first, "$.content[2].sets[*].round")).containsExactly(GTG);

        assertThat(queriesFor("/api/v1/exercises/" + bench + "/history?size=5"))
                .isEqualTo(queriesFor("/api/v1/exercises/" + bench + "/history?size=2"));
    }

    // ── 도우미

    private String day(int daysAgo) {
        return LocalDate.now(clock).minusDays(daysAgo).toString();
    }

    /** 가장 최근 날의 세트를 "회차:무게"로 */
    private List<String> history() throws Exception {
        List<Map<String, Object>> sets = JsonPath.read(historyJson(), "$.content[0].sets");
        return sets.stream().map(set -> set.get("round") + ":" + ((Number) set.get("weightKg")).intValue()).toList();
    }

    private String historyJson() throws Exception {
        return read("/api/v1/exercises/" + bench + "/history");
    }

    private long queriesFor(String path) throws Exception {
        Statistics statistics = emf.unwrap(SessionFactory.class).getStatistics();
        boolean before = statistics.isStatisticsEnabled();
        statistics.setStatisticsEnabled(true);
        try {
            em.clear();
            statistics.clear();
            read(path);
            return statistics.getPrepareStatementCount();
        } finally {
            statistics.setStatisticsEnabled(before);
        }
    }

    private long openDay(LocalDate day) throws Exception {
        String body = mvc.perform(post("/api/v1/workout-sessions").header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"performedOn\":\"" + day + "\"}"))
                .andExpect(status().is2xxSuccessful())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private void add(long session, int weight, int round) throws Exception {
        add(session, weight, round, "");
    }

    private void add(long session, int weight, int round, String extra) throws Exception {
        mvc.perform(post("/api/v1/workout-sessions/" + session + "/sets").header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + bench + ",\"weightKg\":"
                                + weight + ",\"reps\":5,\"round\":" + round + extra + "}"))
                .andExpect(status().isCreated());
    }

    private String read(String path) throws Exception {
        return mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }
}
