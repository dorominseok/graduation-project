package com.fitness.backend.importing.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.auth.service.AuthService.AuthResult;
import com.jayway.jsonpath.JsonPath;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterEach;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * 같은 날 일지가 여럿일 때와, 전에 가져온 기록과 겹칠 때(결정 기록 D-28).
 *
 * <p>{@code 409}가 정말 모두 되돌리는지 봐야 해서 테스트에 트랜잭션을 걸지 않는다. 만든 계정은 끝나고 지운다.
 * 번호를 모르던 때(2026-12 이전)의 기록은 {@code sourceWorkoutId} 없이 저장해 만든다 — 고정 번호가 그때와 같다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class ImportJournalApiTest {

    private static final String[] A = {"1세트 60kg 10회", "2세트 60kg 10회"};
    private static final String[] B = {"1세트 80kg 5회", "2세트 80kg 5회"};
    private static final List<String> A_ROWS = List.of("1:1:60x10", "1:2:60x10");

    @Autowired MockMvc mvc;
    @Autowired AuthService authService;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper om;
    @Autowired Clock clock;

    private String me;
    private long userId;
    private LocalDate day;

    @BeforeEach
    void setUp() {
        String email = "ij" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        AuthResult result = authService.signUp(email, "hunter2hunter2", "민석");
        me = "Bearer " + result.tokens().accessToken();
        userId = result.user().getId();
        day = LocalDate.now(clock).minusDays(2);
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("delete from workout_sessions where user_id = ?", userId);
        jdbc.update("delete from users where id = ?", userId);
    }

    // ── 같은 날 다른 일지

    @Test
    @DisplayName("같은 날 다른 번호의 일지를 따로 가져오면 2회차로 들어가고, 둘 다 다시 가져와도 늘지 않는다")
    void separateAndReplay() throws Exception {
        save(journal(1, A)).andExpect(counts(0, 2, 0));
        save(journal(2, B)).andExpect(counts(0, 2, 0));
        save(journal(1, A)).andExpect(counts(0, 0, 2));
        save(journal(2, B)).andExpect(counts(0, 0, 2));

        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:80x5", "2:2:80x5");
    }

    @Test
    @DisplayName("한 번에 붙여넣으면 회차 둘 — 빈 날이면 운동 시간은 두 일지를 더한다")
    void combined() throws Exception {
        String text = day + " 바디캘린더 1번째 운동 일지\n\n자유 운동 40분\n\n벤치 프레스: 바벨\n" + String.join("\n", A)
                + "\n\n" + day + " 바디캘린더 2번째 운동 일지\n\n자유 운동 25분\n\n벤치 프레스: 바벨\n" + String.join("\n", B);
        String preview = preview(text);
        assertThat((List<?>) JsonPath.read(preview, "$.days[*].sourceWorkoutId")).isEqualTo(List.of("1", "2"));

        send(requestOf(preview)).andExpect(status().isCreated())
                .andExpect(counts(0, 2, 0)).andExpect(counts(1, 2, 0))
                .andExpect(jsonPath("$.days[1].sourceWorkoutId").value("2"));
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:80x5", "2:2:80x5");
        assertThat(jdbc.queryForObject("select duration_override_sec from workout_sessions where user_id = ?",
                Integer.class, userId)).isEqualTo(65 * 60);
    }

    @Test
    @DisplayName("한 번에 붙여넣은 두 일지는 내용이 똑같아도 둘 다 들어간다")
    void combinedWithIdenticalValues() throws Exception {
        send(requestOf(preview(journal(1, A) + "\n" + journal(2, A))))
                .andExpect(counts(0, 2, 0)).andExpect(counts(1, 2, 0));
        send(requestOf(preview(journal(1, A) + "\n" + journal(2, A))))
                .andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:60x10", "2:2:60x10");
    }

    @Test
    @DisplayName("이미 가져온 일지에 세트를 덧붙여 다시 가져오면 덧붙인 것만, 그 일지의 회차에")
    void threeSetsAndAppend() throws Exception {
        save(journal(1, A));
        save(journal(2, B));
        save(journal(1, "1세트 60kg 10회", "2세트 60kg 10회", "3세트 65kg 8회")).andExpect(counts(0, 1, 2));
        save(journal(2, "1세트 80kg 5회", "2세트 80kg 5회", "3세트 85kg 4회")).andExpect(counts(0, 1, 2));

        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "1:3:65x8", "2:1:80x5", "2:2:80x5", "2:3:85x4");
    }

    // ── 번호를 모르던 때의 기록과

    @Test
    @DisplayName("번호 없이 가져왔던 일지를 번호와 함께 다시 가져오면 그대로 둔다 — 기존 행은 바뀌지 않는다")
    void legacyRetry() throws Exception {
        saveWithoutNumbers(journal(1, A));
        List<Map<String, Object>> before = rawRows();
        save(journal(1, A)).andExpect(counts(0, 0, 2));
        assertThat(rawRows()).isEqualTo(before);
    }

    @Test
    @DisplayName("한 날로 합쳐 가져왔던 두 일지도 같은 글이면 알아본다")
    void legacyMergedRetry() throws Exception {
        // 그때는 같은 날짜를 한 날로 합쳤다 — 벤치프레스가 두 번 나오는 하루
        ObjectNode request = requestOf(preview(journal(1, A) + "\n" + journal(2, B)));
        ArrayNode days = (ArrayNode) request.get("days");
        ((ArrayNode) days.get(0).get("exercises")).addAll((ArrayNode) days.get(1).get("exercises"));
        days.remove(1);
        ((ObjectNode) days.get(0)).remove("sourceWorkoutId");
        send(request).andExpect(counts(0, 4, 0));
        List<Map<String, Object>> before = rawRows();

        send(requestOf(preview(journal(1, A) + "\n" + journal(2, B))))
                .andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        assertThat(rawRows()).isEqualTo(before);
    }

    @Test
    @DisplayName("전에 조용히 빠졌던 오후 일지 — 오전 일지와 함께 넣으면 오후만 새 회차로 되살아난다(글 순서와 상관없이)")
    void lostJournalRecovered() throws Exception {
        saveWithoutNumbers(journal(1, A));
        send(requestOf(preview(journal(2, B) + "\n" + journal(1, A))))
                .andExpect(counts(0, 2, 0)).andExpect(counts(1, 0, 2));
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:80x5", "2:2:80x5");
    }

    @Test
    @DisplayName("오후 일지만 넣으면 옛 기록과 값이 달라 409 — 새 회차로 추가를 고르면 들어가고, 다음부터는 묻지 않는다")
    void legacyConflictThenAdd() throws Exception {
        saveWithoutNumbers(journal(1, A));
        ObjectNode request = requestOf(preview(journal(2, B)));
        send(request).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("IMPORT_CONFLICT"))
                .andExpect(jsonPath("$.errors[0].field").value("days[0]"))
                .andExpect(jsonPath("$.errors[0].reason").value("전에 가져온 기록과 내용이 달라요"));
        assertThat(rows()).isEqualTo(A_ROWS);

        choose(request, 0, "ADD");
        send(request).andExpect(status().isCreated()).andExpect(counts(0, 2, 0));
        send(request).andExpect(counts(0, 0, 2));
        save(journal(2, B)).andExpect(counts(0, 0, 2));
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:80x5", "2:2:80x5");
    }

    // ── 무엇인지 알 수 없는 것

    @Test
    @DisplayName("원본에서 고친 일지는 409로 모두 되돌린다 — 앞날의 새 일지·짝도 남지 않는다")
    void changedJournalRollsBack() throws Exception {
        save(journal(1, A));
        LocalDate earlier = day.minusDays(1);
        ObjectNode request = requestOf(preview(journal(earlier, 9, "1세트 50kg 10회") + "\n"
                + journal(1, "1세트 60kg 10회", "2세트 62.5kg 10회")));
        for (JsonNode each : request.get("days")) {
            ((ObjectNode) each.get("exercises").get(0)).put("remember", true);
        }
        send(request).andExpect(status().isConflict()).andExpect(jsonPath("$.errors[0].field").value("days[1]"));
        assertThat(rows()).isEqualTo(A_ROWS);
        assertThat(count("select count(*) from workout_sessions where user_id = ?")).isEqualTo(1);
        assertThat(count("select count(*) from exercise_import_aliases where user_id = ?")).isZero();

        // 건너뛰면 나머지 날만 들어간다. 건너뛴 일지의 세트는 그대로
        choose(request, 1, "SKIP");
        send(request).andExpect(status().isCreated())
                .andExpect(counts(0, 1, 0)).andExpect(counts(1, 0, 0))
                .andExpect(jsonPath("$.days[1].skipped").value(2));
        assertThat(rows()).containsExactly("1:1:50x10", "1:1:60x10", "1:2:60x10");
    }

    @Test
    @DisplayName("앱에서 고친 세트를 다시 가져와도 덮어쓰지 않는다. 새 회차로 추가했던 일지는 지운 세트를 되살리지 않는다")
    void editedInApp() throws Exception {
        save(journal(1, A));
        long sessionId = count("select id from workout_sessions where user_id = ?");
        edit(sessionId, "{\"reps\":8}");
        ObjectNode request = requestOf(preview(journal(1, A)));
        send(request).andExpect(status().isConflict());
        assertThat(rows()).containsExactly("1:1:60x8", "1:2:60x10");

        choose(request, 0, "ADD");
        send(request).andExpect(counts(0, 2, 0));
        assertThat(rows()).containsExactly("1:1:60x8", "1:2:60x10", "2:1:60x10", "2:2:60x10");

        long added = count("select max(w.id) from workout_sets w join workout_sessions s on s.id = w.session_id"
                + " where s.user_id = ?");
        mvc.perform(delete("/api/v1/workout-sessions/" + sessionId + "/sets/" + added)
                .header(HttpHeaders.AUTHORIZATION, me)).andExpect(status().isNoContent());
        save(journal(1, A)).andExpect(counts(0, 0, 2));
        assertThat(rows()).containsExactly("1:1:60x8", "1:2:60x10", "2:1:60x10");
    }

    @Test
    @DisplayName("번호만 다르고 똑같은 기록을 따로 가져오면 묻는다 — 추가를 고르면 2회차, 건너뛰면 그대로")
    void separateWithIdenticalValues() throws Exception {
        save(journal(1, A));
        ObjectNode request = requestOf(preview(journal(2, A)));
        send(request).andExpect(status().isConflict())
                .andExpect(jsonPath("$.errors[0].reason").value("이날 똑같은 기록이 이미 있어요"));
        choose(request, 0, "SKIP");
        send(request).andExpect(status().isCreated())
                .andExpect(jsonPath("$.days[0].skipped").value(2)).andExpect(counts(0, 0, 0));
        assertThat(rows()).isEqualTo(A_ROWS);

        choose(request, 0, "ADD");
        send(request).andExpect(counts(0, 2, 0));
        save(journal(2, A)).andExpect(counts(0, 0, 2));
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:60x10", "2:2:60x10");
    }

    @Test
    @DisplayName("직접 기록한 세트는 값이 같아도 견주지 않는다")
    void manualSetsAreNotCandidates() throws Exception {
        long sessionId = openDay();
        addManual(sessionId, 1);
        save(journal(1, "1세트 60kg 10회")).andExpect(status().isCreated()).andExpect(counts(0, 1, 0));
        assertThat(rows()).containsExactly("1:1:60x10", "2:1:60x10");
    }

    @Test
    @DisplayName("종목을 바꿔 골라 다시 가져와도 글이 같으면 같은 일지다 — 넣어 둔 종목은 그대로")
    void otherExerciseChosen() throws Exception {
        save(journal(1, A));
        ObjectNode request = requestOf(preview(journal(1, A)));
        long pullUp = jdbc.queryForObject(
                "select id from exercises where owner_id is null and name_ko = '풀업'", Long.class);
        ((ObjectNode) request.get("days").get(0).get("exercises").get(0)).put("exerciseId", pullUp);
        send(request).andExpect(counts(0, 0, 2));
        assertThat(rows()).isEqualTo(A_ROWS);
    }

    // ── 회차 한도, 요청 검증, 남의 기록, 동시 요청

    @Test
    @DisplayName("20회차까지 찼으면 마지막 회차에 밀어 넣지 않고 409. GTG만 있는 날이면 1회차부터")
    void roundLimitAndGtg() throws Exception {
        long sessionId = openDay();
        addManual(sessionId, 0);
        save(journal(1, A)).andExpect(counts(0, 2, 0));
        assertThat(rows()).containsExactly("0:1:60x10", "1:1:60x10", "1:2:60x10");

        addManual(sessionId, 20);
        save(journal(2, B)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("IMPORT_CONFLICT"))
                .andExpect(jsonPath("$.errors").doesNotExist());
        assertThat(rows()).hasSize(4);
        // 이미 있는 일지는 회차를 새로 쓰지 않으므로 그대로 된다
        save(journal(1, A)).andExpect(counts(0, 0, 2));
    }

    @Test
    @DisplayName("같은 날짜에 같은 번호 두 번, 번호 없이 두 번은 400")
    void duplicatedJournals() throws Exception {
        for (String number : new String[] {"7", null, "  "}) {
            ObjectNode request = requestOf(preview(journal(1, A) + "\n" + journal(2, B)));
            request.get("days").forEach(each -> ((ObjectNode) each).put("sourceWorkoutId", number));
            send(request).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        }
        assertThat(rows()).isEmpty();
    }

    @Test
    @DisplayName("다른 사람이 같은 날 같은 번호의 일지를 가져왔어도 상관없다")
    void othersAreInvisible() throws Exception {
        save(journal(1, A));
        String mine = me;
        long myId = userId;
        setUp();
        try {
            save(journal(1, B)).andExpect(status().isCreated()).andExpect(counts(0, 2, 0));
            assertThat(rows()).containsExactly("1:1:80x5", "1:2:80x5");
        } finally {
            cleanUp();
            me = mine;
            userId = myId;
        }
        assertThat(rows()).isEqualTo(A_ROWS);
    }

    @Test
    @DisplayName("같은 날 일지 넷을 동시에, 하나는 두 번 보내도 회차가 겹치지 않고 한 번씩만 들어간다")
    void simultaneousImports() throws Exception {
        List<ObjectNode> requests = new ArrayList<>();
        for (int number : new int[] {1, 2, 3, 4, 4}) {
            requests.add(requestOf(preview(journal(number, "1세트 " + number + "0kg 10회", "2세트 " + number + "0kg 9회"))));
        }
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(requests.size());
        try {
            List<Future<Integer>> statuses = new ArrayList<>();
            for (ObjectNode request : requests) {
                statuses.add(pool.submit(() -> {
                    start.await();
                    return send(request).andReturn().getResponse().getStatus();
                }));
            }
            start.countDown();
            for (Future<Integer> each : statuses) {
                assertThat(each.get()).isEqualTo(201);
            }
        } finally {
            pool.shutdown();
        }

        List<String> saved = rows();
        assertThat(saved).hasSize(8);
        Set<String> rounds = new HashSet<>();
        for (int i = 0; i < saved.size(); i += 2) {
            String[] first = saved.get(i).split(":");
            String[] second = saved.get(i + 1).split(":");
            assertThat(second[0]).isEqualTo(first[0]);
            assertThat(second[2].split("x")[0]).isEqualTo(first[2].split("x")[0]);
            assertThat(List.of(first[1], second[1])).containsExactly("1", "2");
            rounds.add(first[0]);
        }
        assertThat(rounds).containsExactlyInAnyOrder("1", "2", "3", "4");
    }

    // ── 도우미

    private String journal(int number, String... setLines) {
        return journal(day, number, setLines);
    }

    private static String journal(LocalDate date, int number, String... setLines) {
        return date + " 바디캘린더 " + number + "번째 운동 일지\n\n벤치 프레스: 바벨\n" + String.join("\n", setLines) + "\n";
    }

    private String preview(String text) throws Exception {
        ObjectNode body = om.createObjectNode();
        body.put("text", text);
        return mvc.perform(post("/api/v1/imports/preview").header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON).content(om.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    /** 화면처럼 — 미리보기를 그대로 저장 요청으로 */
    private ObjectNode requestOf(String previewBody) {
        ObjectNode request = om.createObjectNode();
        ArrayNode days = request.putArray("days");
        for (JsonNode each : om.readTree(previewBody).get("days")) {
            ObjectNode out = days.addObject();
            out.put("date", each.get("date").asString());
            out.set("sourceWorkoutId", each.get("sourceWorkoutId"));
            out.set("minutes", each.get("minutes"));
            ArrayNode exercises = out.putArray("exercises");
            for (JsonNode exercise : each.get("exercises")) {
                ObjectNode item = exercises.addObject();
                item.put("source", exercise.get("source").asString());
                item.put("exerciseId", exercise.get("exercise").get("id").asLong());
                item.put("remember", false);
                item.set("sets", exercise.get("sets"));
            }
        }
        return request;
    }

    private ResultActions send(ObjectNode request) throws Exception {
        return mvc.perform(post("/api/v1/imports").header(HttpHeaders.AUTHORIZATION, me)
                .contentType(MediaType.APPLICATION_JSON).content(om.writeValueAsString(request)));
    }

    private ResultActions save(String text) throws Exception {
        return send(requestOf(preview(text)));
    }

    /** 번호를 모르는 화면이 보내는 꼴 */
    private void saveWithoutNumbers(String text) throws Exception {
        ObjectNode request = requestOf(preview(text));
        request.get("days").forEach(each -> ((ObjectNode) each).remove("sourceWorkoutId"));
        send(request).andExpect(status().isCreated());
    }

    private static void choose(ObjectNode request, int index, String choice) {
        ((ObjectNode) request.get("days").get(index)).put("onConflict", choice);
    }

    private static org.springframework.test.web.servlet.ResultMatcher counts(int index, int added, int alreadyThere) {
        return result -> {
            jsonPath("$.days[" + index + "].added").value(added).match(result);
            jsonPath("$.days[" + index + "].alreadyThere").value(alreadyThere).match(result);
        };
    }

    /** 날짜·회차·저장 순서대로 "회차:번호:무게x횟수" */
    private List<String> rows() {
        return jdbc.queryForList("select w.round_no || ':' || w.set_no || ':' || trim_scale(w.weight_kg) || 'x' || w.reps"
                + " from workout_sets w join workout_sessions s on s.id = w.session_id where s.user_id = ?"
                + " order by s.performed_on, w.round_no, w.recorded_at, w.id", String.class, userId);
    }

    private List<Map<String, Object>> rawRows() {
        return jdbc.queryForList("select w.* from workout_sets w join workout_sessions s on s.id = w.session_id"
                + " where s.user_id = ? order by w.id", userId);
    }

    private long count(String sql) {
        return jdbc.queryForObject(sql, Long.class, userId);
    }

    private long openDay() throws Exception {
        String body = mvc.perform(post("/api/v1/workout-sessions").header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"performedOn\":\"" + day + "\"}"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private void addManual(long sessionId, int round) throws Exception {
        long bench = jdbc.queryForObject(
                "select id from exercises where owner_id is null and name_ko = '바벨 벤치프레스'", Long.class);
        mvc.perform(post("/api/v1/workout-sessions/" + sessionId + "/sets").header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + bench
                                + ",\"weightKg\":60,\"reps\":10,\"round\":" + round + "}"))
                .andExpect(status().isCreated());
    }

    /** 그날 첫 세트를 고친다 */
    private void edit(long sessionId, String json) throws Exception {
        String body = mvc.perform(get("/api/v1/workout-sessions/" + sessionId).header(HttpHeaders.AUTHORIZATION, me))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        int setId = JsonPath.read(body, "$.exercises[0].sets[0].id");
        mvc.perform(patch("/api/v1/workout-sessions/" + sessionId + "/sets/" + setId)
                        .header(HttpHeaders.AUTHORIZATION, me).contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isOk());
    }
}
