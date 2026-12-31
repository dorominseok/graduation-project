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
import java.time.LocalTime;
import java.time.OffsetDateTime;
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
 * 같은 날 일지가 여럿일 때와, 전에 가져온 기록과 겹칠 때(결정 기록 D-28·D-30), 가져온 회차의 운동 시간(D-29),
 * 한 글 안에서 되풀이된 일지(D-31).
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
        assertThat((Integer) JsonPath.read(day(), "$.effectiveDurationSec")).isEqualTo(65 * 60);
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
        saveMergedWithoutNumbers();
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

    // ── 번호를 모르던 때의 기록과 일부만 같은 것(D-30)

    @Test
    @DisplayName("번호 없던 기록의 일부와만 같으면 묻는다 — 고르기 전에는 세트도 시간도 그대로, 추가하면 새 회차에만")
    void partOfLegacyRecord() throws Exception {
        for (String text : List.of(journal(2, "1세트 60kg 10회"), timed(2, 25, "1세트 60kg 10회"))) {
            jdbc.update("delete from workout_sessions where user_id = ?", userId);
            saveWithoutNumbers(journal(1, A));
            List<Map<String, Object>> before = rawRows();

            ObjectNode request = requestOf(preview(text));
            send(request).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.errors[0].field").value("days[0]"))
                    .andExpect(jsonPath("$.errors[0].reason").value("전에 가져온 기록과 일부만 같아요"));
            choose(request, 0, "SKIP");
            send(request).andExpect(status().isCreated()).andExpect(jsonPath("$.days[0].skipped").value(1));
            assertThat(rawRows()).isEqualTo(before);
            assertThat(roundTimes()).containsExactly("1:-:-");

            choose(request, 0, "ADD");
            send(request).andExpect(status().isCreated()).andExpect(counts(0, 1, 0));
            assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:60x10");
            assertThat(roundTimes()).containsExactly("1:-:-", text.contains("25분") ? "2:-:1500" : "2:-:-");

            // 다음부터는 묻지 않는다
            save(text).andExpect(status().isCreated()).andExpect(counts(0, 0, 1));
        }
    }

    @Test
    @DisplayName("번호가 없는 글도 넣어 둔 기록의 일부와만 같으면 묻는다")
    void partOfRecordWithoutNumber() throws Exception {
        saveWithoutNumbers(journal(1, A));
        ObjectNode request = requestOf(preview(timed(1, 25, "1세트 60kg 10회")));
        ((ObjectNode) request.get("days").get(0)).remove("sourceWorkoutId");
        send(request).andExpect(status().isConflict());
        assertThat(roundTimes()).containsExactly("1:-:-");

        choose(request, 0, "ADD");
        send(request).andExpect(counts(0, 1, 0));
        send(request).andExpect(counts(0, 0, 1));
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:60x10");
    }

    @Test
    @DisplayName("한 회차에 합쳐진 옛 기록은 두 일지를 함께 넣으면 알아보고, 하나만 넣으면 묻는다")
    void oneOfMergedLegacyJournals() throws Exception {
        saveMergedWithoutNumbers();
        send(requestOf(preview(journal(1, A) + "\n" + journal(2, B))))
                .andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        save(timed(1, 40, A)).andExpect(status().isConflict());
        assertThat(roundTimes()).containsExactly("1:-:-");
        assertThat(rows()).hasSize(4);
    }

    @Test
    @DisplayName("번호 없던 기록이 두 회차에 나뉘어 있으면 묻는다 — 어느 회차의 시간인지 모른다")
    void legacyRecordInTwoRounds() throws Exception {
        String text = timed(1, 40, "1세트 60kg 10회", "2세트 60kg 10회", "3세트 65kg 8회");
        saveWithoutNumbers(journal(1, "1세트 60kg 10회", "2세트 60kg 10회", "3세트 65kg 8회"));
        jdbc.update("update workout_sets set round_no = 2, set_no = 1 where set_no = 3"
                + " and session_id = (select id from workout_sessions where user_id = ?)", userId);

        save(text).andExpect(status().isConflict());
        assertThat(roundTimes()).containsExactly("1:-:-", "2:-:-");
    }

    @Test
    @DisplayName("번호 없던 기록과 통째로 같으면 묻지 않고 비어 있던 시간만 채운다")
    void wholeLegacyRecordGetsItsTime() throws Exception {
        saveWithoutNumbers(journal(1, A));
        save(timed(1, 40, A)).andExpect(status().isCreated()).andExpect(counts(0, 0, 2));
        assertThat(roundTimes()).containsExactly("1:-:2400");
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

    // ── 가져온 회차의 운동 시간(D-29)

    @Test
    @DisplayName("일지의 N분이 그 회차의 시간이고, 언제 했는지는 몰라 시작 시각이 없다")
    void roundTimeFromJournal() throws Exception {
        save(timed(1, 40, A));

        assertThat(roundTimes()).containsExactly("1:-:2400");
        assertThat(dayTime()).isEqualTo("-:2400");
    }

    @Test
    @DisplayName("같은 날 일지를 따로 가져와도 회차마다 제 시간이 있고 하루 시간은 둘을 더한다")
    void roundTimesAddUp() throws Exception {
        save(timed(1, 40, A));
        save(timed(2, 25, B));

        assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
        assertThat(dayTime()).isEqualTo("-:3900");
    }

    @Test
    @DisplayName("직접 기록한 회차는 그대로 재고, 하루 시간은 가져온 회차의 시간을 더한다 — 목록도 같다")
    void liveRoundAndImportedRound() throws Exception {
        long sessionId = openDay();
        addManual(sessionId, 1);
        addManual(sessionId, 1);
        recordedFrom(1, "19:00");
        assertThat(dayTime()).isEqualTo("19:00:690");

        save(timed(1, 25, B));

        assertThat(roundTimes()).containsExactly("1:19:00:690", "2:-:1500");
        assertThat(dayTime()).isEqualTo("-:2190");
        mvc.perform(get("/api/v1/workout-sessions").header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(jsonPath("$.content[0].effectiveDurationSec").value(2190));
    }

    @Test
    @DisplayName("가져온 날에 이어서 직접 기록하면 그 시간도 더한다 — 다음 회차든 같은 회차든")
    void liveAfterImport() throws Exception {
        save(timed(1, 40, A));
        long sessionId = openDay();
        addManual(sessionId, 2);
        recordedFrom(2, "19:00");
        assertThat(roundTimes()).containsExactly("1:-:2400", "2:19:00:90");
        assertThat(dayTime()).isEqualTo("-:2490");

        addManual(sessionId, 1);
        recordedFrom(1, "20:00");
        assertThat(roundTimes()).containsExactly("1:-:2490", "2:19:00:90");
        assertThat(dayTime()).isEqualTo("-:2580");
    }

    @Test
    @DisplayName("일지에 시간이 없으면 회차 시간도 없다 — 1분 남짓으로 보이지 않는다")
    void journalWithoutMinutes() throws Exception {
        save(journal(1, A));

        assertThat(roundTimes()).containsExactly("1:-:-");
        assertThat(dayTime()).isEqualTo("-:-");
    }

    @Test
    @DisplayName("가져온 회차를 지우면 그 시간도 빠지고, 그 회차에 새로 한 운동에 붙지 않는다")
    void deletedRoundLosesItsTime() throws Exception {
        save(timed(1, 40, A));
        save(timed(2, 25, B));
        long sessionId = openDay();
        mvc.perform(delete("/api/v1/workout-sessions/" + sessionId + "/exercises/" + bench() + "?round=2")
                .header(HttpHeaders.AUTHORIZATION, me)).andExpect(status().isNoContent());
        assertThat(roundTimes()).containsExactly("1:-:2400");
        assertThat(dayTime()).isEqualTo("-:2400");

        addManual(sessionId, 2);
        recordedFrom(2, "19:00");
        assertThat(roundTimes()).containsExactly("1:-:2400", "2:19:00:90");

        // 그 자리에 시간이 없는 일지가 들어가도 지운 일지의 시간을 물려받지 않는다
        mvc.perform(delete("/api/v1/workout-sessions/" + sessionId + "/exercises/" + bench() + "?round=2")
                .header(HttpHeaders.AUTHORIZATION, me)).andExpect(status().isNoContent());
        save(journal(3, B));
        assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:-");
    }

    @Test
    @DisplayName("세트를 덧붙인 일지를 다시 가져오면 시간도 새 일지의 것으로")
    void appendedJournalUpdatesTime() throws Exception {
        save(timed(1, 40, A));
        save(timed(1, 55, "1세트 60kg 10회", "2세트 60kg 10회", "3세트 65kg 8회")).andExpect(counts(0, 1, 2));

        assertThat(roundTimes()).containsExactly("1:-:3300");
    }

    @Test
    @DisplayName("회차 시간을 두기 전에 가져온 날은 하루 시간이 그대로고, 일지를 다시 넣으면 회차마다 채워진다")
    void recordsBeforeRoundTime() throws Exception {
        save(timed(1, 40, A));
        save(timed(2, 25, B));
        // V26 전의 꼴 — 빈 날에 먼저 넣은 일지의 시간만 하루 보정값으로 들어 있다
        jdbc.update("update workout_sessions set imported_minutes = null, duration_override_sec = 2400"
                + " where user_id = ?", userId);
        assertThat(roundTimes()).containsExactly("1:-:-", "2:-:-");
        assertThat(dayTime()).isEqualTo("-:2400");

        save(timed(2, 25, B)).andExpect(counts(0, 0, 2));
        assertThat(roundTimes()).containsExactly("1:-:-", "2:-:1500");
        assertThat(dayTime()).isEqualTo("-:2400");

        save(timed(1, 40, A)).andExpect(counts(0, 0, 2));
        assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
        assertThat(dayTime()).isEqualTo("-:3900");
    }

    @Test
    @DisplayName("직접 고친 하루 시간은 같은 일지를 다시 넣어도, 새 회차를 더해도 그대로다. 보정을 풀면 계산한 시간")
    void manualOverrideIsKept() throws Exception {
        save(timed(1, 40, A));
        overrideDuration(3000);
        save(timed(1, 40, A)).andExpect(counts(0, 0, 2));
        assertThat(dayTime()).isEqualTo("-:3000");

        save(timed(2, 25, B)).andExpect(counts(0, 2, 0));
        save(timed(1, 40, "1세트 60kg 10회", "2세트 60kg 10회", "3세트 65kg 8회")).andExpect(counts(0, 1, 2));
        assertThat(dayTime()).isEqualTo("-:3000");
        assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");

        overrideDuration(0);
        assertThat(dayTime()).isEqualTo("-:3900");
    }

    @Test
    @DisplayName("회차 시간을 채워도 하루 보정값은 V26 전에 가져오기가 넣은 값(첫 일지나 앞 일지들의 합)일 때만 푼다")
    void onlyImportedOverrideIsReleased() throws Exception {
        String both = timed(1, 40, A) + "\n" + timed(2, 25, B);
        save(both);
        for (int override : new int[] {40 * 60, 65 * 60, 50 * 60, 25 * 60}) {
            jdbc.update("update workout_sessions set imported_minutes = null, duration_override_sec = ? where user_id = ?",
                    override, userId);
            save(both).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
            boolean fromImport = override == 40 * 60 || override == 65 * 60;
            assertThat(dayTime()).isEqualTo("-:" + (fromImport ? 3900 : override));
        }
    }

    @Test
    @DisplayName("회차가 없던 때 한 회차에 합쳐진 두 일지를 다시 넣어도 시간이 줄지 않는다. 비어 있으면 둘을 더해 채운다")
    void journalsMergedIntoOneRound() throws Exception {
        String both = timed(1, 40, A) + "\n" + timed(2, 25, B);
        save(both);
        jdbc.update("update workout_sets set round_no = 1, set_no = set_no + 2 where round_no = 2"
                + " and session_id = (select id from workout_sessions where user_id = ?)", userId);
        jdbc.update("update workout_sessions set imported_minutes = '{1:65}' where user_id = ?", userId);

        save(both).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        save(timed(2, 25, B)).andExpect(counts(0, 0, 2));
        assertThat(roundTimes()).containsExactly("1:-:3900");

        jdbc.update("update workout_sessions set imported_minutes = null where user_id = ?", userId);
        save(both).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        assertThat(roundTimes()).containsExactly("1:-:3900");
    }

    @Test
    @DisplayName("한 회차에 합쳐졌는데 첫 일지의 시간만 남은 기록 — 두 일지를 다시 넣으면 합으로 채운다. 여러 번 넣어도 늘지 않는다")
    void sharedRoundGetsWholeTime() throws Exception {
        saveMergedWithoutNumbers();
        // 그때는 첫 일지의 40분만 하루 보정값에 넣었고, V26이 1회차의 시간으로 옮겼다
        setMinutes("{1:40}");
        List<Map<String, Object>> before = rawRows();

        String a = timed(1, 40, A);
        String b = timed(2, 25, B);
        for (int i = 0; i < 3; i++) {
            save(a + "\n" + b).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
            assertThat(roundTimes()).containsExactly("1:-:3900");
            assertThat(dayTime()).isEqualTo("-:3900");
        }
        // 합쳐 넣던 때와 순서가 다르면 어느 세트가 어느 일지의 것인지 알 수 없다 — 묻고, 시간은 그대로
        save(b + "\n" + a).andExpect(status().isConflict());
        assertThat(roundTimes()).containsExactly("1:-:3900");
        assertThat(rawRows()).isEqualTo(before);
    }

    @Test
    @DisplayName("회차가 없던 때 따로 가져온 두 일지도 함께 다시 넣으면 시간을 합으로 채운다")
    void separatelyImportedSharedRound() throws Exception {
        saveWithoutNumbers(timed(1, 40, A));
        saveWithoutNumbers(curls(2, 25));
        jdbc.update("update workout_sets set round_no = 1 where round_no = 2"
                + " and session_id = (select id from workout_sessions where user_id = ?)", userId);
        setMinutes("{1:40}");

        save(timed(1, 40, A) + "\n" + curls(2, 25)).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 1));
        assertThat(roundTimes()).containsExactly("1:-:3900");
    }

    @Test
    @DisplayName("시간을 모르는 일지가 섞여 있으면 아는 만큼만 두고, 나중에 모두 알게 되면 합으로 채운다")
    void sharedRoundWaitsForEveryTime() throws Exception {
        saveMergedWithoutNumbers();
        for (int i = 0; i < 2; i++) {
            save(timed(1, 40, A) + "\n" + journal(2, B)).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
            assertThat(roundTimes()).containsExactly("1:-:2400");
        }
        save(timed(1, 40, A) + "\n" + timed(2, 25, B)).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        assertThat(roundTimes()).containsExactly("1:-:3900");
    }

    @Test
    @DisplayName("회차와 일지들이 빈틈없이 맞지 않거나, 남은 시간이 그 일지들의 것이 아니면 회차 시간을 바꾸지 않는다")
    void sharedRoundTimeIsKeptWhenUnclear() throws Exception {
        String both = timed(1, 40, A) + "\n" + timed(2, 25, B);
        saveMergedWithoutNumbers();
        // 하루 시간을 50분으로 고친 것을 V26이 옮긴 꼴 — 40·25·65 어느 것도 아니다
        setMinutes("{1:50}");
        save(both).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        assertThat(roundTimes()).containsExactly("1:-:3000");

        // 일지 하나만
        setMinutes("{1:40}");
        save(timed(1, 40, A)).andExpect(status().isConflict());
        assertThat(roundTimes()).containsExactly("1:-:2400");

        // 함께 넣은 일지들의 것이 아닌 가져온 세트가 그 회차에 하나 더
        saveWithoutNumbers(curls(3, 30));
        jdbc.update("update workout_sets set round_no = 1 where round_no = 2"
                + " and session_id = (select id from workout_sessions where user_id = ?)", userId);
        setMinutes("{1:40}");
        save(both).andExpect(status().isConflict());
        assertThat(roundTimes()).containsExactly("1:-:2400");

        // 앱에서 세트를 지워 한 일지가 온전하지 않다
        jdbc.update("delete from workout_sets where weight_kg = 80 and set_no = 4"
                + " and session_id = (select id from workout_sessions where user_id = ?)", userId);
        save(both).andExpect(status().isConflict());
        assertThat(roundTimes()).containsExactly("1:-:2400");
    }

    @Test
    @DisplayName("합쳐진 회차의 시간을 채워도 다른 회차와 직접 고친 하루 시간은 그대로다")
    void sharedRoundLeavesTheRestAlone() throws Exception {
        saveMergedWithoutNumbers();
        save(curls(3, 30)).andExpect(counts(0, 1, 0));
        long sessionId = count("select id from workout_sessions where user_id = ?");
        addManual(sessionId, 3);
        addManual(sessionId, 3);
        recordedFrom(3, "19:00");
        setMinutes("{1:40,2:30}");
        overrideDuration(3000);

        String both = timed(1, 40, A) + "\n" + timed(2, 25, B);
        for (String text : List.of(both, both + "\n" + curls(3, 30))) {
            save(text).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
            assertThat(roundTimes()).containsExactly("1:-:3900", "2:-:1800", "3:19:00:690");
            assertThat(dayTime()).isEqualTo("-:3000");
        }

        overrideDuration(0);
        assertThat(dayTime()).isEqualTo("-:" + (3900 + 1800 + 690));
    }

    @Test
    @DisplayName("V26이 옮기지 않은 하루 보정값은 회차 시간을 합으로 채우기 전의 값과 견준다")
    void overrideIsComparedBeforeCompleting() throws Exception {
        saveMergedWithoutNumbers();
        save(curls(3, 30)).andExpect(counts(0, 1, 0));
        jdbc.update("update workout_sessions set imported_minutes = '{1:40}', duration_override_sec = 2400"
                + " where user_id = ?", userId);

        save(timed(1, 40, A) + "\n" + timed(2, 25, B) + "\n" + curls(3, 30)).andExpect(counts(2, 0, 1));
        assertThat(roundTimes()).containsExactly("1:-:3900", "2:-:1800");
        assertThat(dayTime()).isEqualTo("-:5700");
    }

    // ── 한 글 안에서 되풀이된 일지(D-31)

    @Test
    @DisplayName("같은 일지를 두 번, 세 번 붙여넣어도 한 번만 들어간다 — 줄바꿈 없이 붙었거나 공백·줄바꿈 꼴이 달라도")
    void repeatedJournalIsReadOnce() throws Exception {
        String a = timed(1, 40, A);
        List<String> texts = List.of(a + "\n" + a, a + a + a, a.strip() + a,
                a + "\n" + a.replace("\n", "\r\n").replace(" ", "\u00a0"),
                a + "\u2028" + a.replace("\n", "\u2028").replace(" ", " \u2009\t") + "\ufeff",
                "\ufeff" + a + a.replace("\n\n", "\n"));
        for (String text : texts) {
            jdbc.update("delete from workout_sessions where user_id = ?", userId);
            save(text).andExpect(status().isCreated()).andExpect(counts(0, 2, 0));
            assertThat(rows()).isEqualTo(A_ROWS);
            assertThat(roundTimes()).containsExactly("1:-:2400");
            // 이미 있는 기록에 다시 두 번
            save(text).andExpect(counts(0, 0, 2));
            assertThat(rows()).isEqualTo(A_ROWS);
        }
        assertThat(om.readTree(preview(a + "\n" + a)).get("repeated").asInt()).isEqualTo(1);
        assertThat(om.readTree(preview(a)).get("repeated").asInt()).isZero();
    }

    @Test
    @DisplayName("여러 날 글을 통째로 두 번 붙여넣어도 일지마다 한 번씩")
    void repeatedDays() throws Exception {
        String both = journal(day.minusDays(1), 1, A) + "\n" + journal(day, 2, B);
        save(both.strip() + both).andExpect(counts(0, 2, 0)).andExpect(counts(1, 2, 0));
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "1:1:80x5", "1:2:80x5");
    }

    @Test
    @DisplayName("줄바꿈 없이 이어 붙인 다른 날 일지는 제 날짜로 들어가고 세트를 잃지 않는다")
    void gluedJournalsKeepTheirDates() throws Exception {
        String text = timed(1, 40, A).replace(day.toString(), day.minusDays(1).toString()).strip()
                + timed(2, 25, B).strip() + " " + timed(3, 30, A);
        save(text).andExpect(status().isCreated());
        assertThat(jdbc.queryForList("select s.performed_on || '=' || w.round_no || ':' || trim_scale(w.weight_kg) || 'x'"
                + " || w.reps from workout_sets w join workout_sessions s on s.id = w.session_id where s.user_id = ?"
                + " order by s.performed_on, w.round_no, w.recorded_at, w.id", String.class, userId))
                .containsExactly(day.minusDays(1) + "=1:60x10", day.minusDays(1) + "=1:60x10",
                        day + "=1:80x5", day + "=1:80x5", day + "=2:60x10", day + "=2:60x10");
    }

    @Test
    @DisplayName("번호가 같은데 내용이 다르면 아무것도 읽지 않고 알린다 — 따로 붙여넣으면 덧붙인 것만 들어가거나 묻는다")
    void sameNumberWithOtherContent() throws Exception {
        String longer = journal(1, A[0], A[1], "3세트 65kg 8회");
        for (String text : List.of(journal(1, A) + "\n" + longer, journal(1, A) + "\n" + journal(1, B),
                timed(1, 40, A) + "\n" + timed(1, 45, A), journal(1, A) + "\n" + curls(1, 10))) {
            readAnyway(text).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                    .andExpect(jsonPath("$.message").value("%d월 %d일 1번째 일지가 두 번 있는데 내용이 달라요. 하나씩 따로 붙여넣어 주세요."
                            .formatted(day.getMonthValue(), day.getDayOfMonth())));
        }

        save(journal(1, A)).andExpect(counts(0, 2, 0));
        save(longer).andExpect(counts(0, 1, 2));
        save(journal(1, B)).andExpect(status().isConflict());
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "1:3:65x8");
    }

    @Test
    @DisplayName("한 일지 안에서 되풀이한 세트·종목과, 번호가 다른 똑같은 일지는 그대로 둔다")
    void realRepetitionIsKept() throws Exception {
        String[] five = {"1세트 60kg 10회", "2세트 60kg 10회", "3세트 60kg 10회", "4세트 60kg 10회", "5세트 60kg 10회"};
        String twice = journal(1, five) + "\n벤치 프레스: 바벨\n" + String.join("\n", five) + "\n";
        String text = twice + "\n" + twice.replace("1번째", "2번째");
        for (int i = 0; i < 2; i++) {
            save(text + "\n" + text).andExpect(counts(0, i == 0 ? 10 : 0, i == 0 ? 0 : 10))
                    .andExpect(counts(1, i == 0 ? 10 : 0, i == 0 ? 0 : 10));
            assertThat(rows()).hasSize(20).filteredOn(row -> row.startsWith("1:")).hasSize(10);
        }
    }

    @Test
    @DisplayName("번호 없는 똑같은 일지가 또 있으면 묻는다 — 건너뛰면 하나, 추가하면 새 회차. 다시 넣어도 늘지 않는다")
    void unnumberedRepeatIsAsked() throws Exception {
        String a = unnumbered(timed(1, 40, A));
        ObjectNode request = requestOf(preview(a + "\n" + a));
        assertThat(asked(a + "\n" + a)).containsExactly("-", "번호 없는 똑같은 일지가 또 있어요");

        // 고르지 않으면 넣지 않는다
        send(request).andExpect(status().isBadRequest());
        assertThat(rows()).isEmpty();

        choose(request, 1, "SKIP");
        send(request).andExpect(counts(0, 2, 0)).andExpect(jsonPath("$.days[1].skipped").value(2));
        assertThat(rows()).isEqualTo(A_ROWS);

        choose(request, 1, "ADD");
        send(request).andExpect(counts(0, 0, 2)).andExpect(counts(1, 2, 0));
        assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:60x10", "2:2:60x10");
        assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:2400");
        send(request).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        choose(request, 1, "SKIP");
        send(request).andExpect(counts(0, 0, 2));
        save(a).andExpect(counts(0, 0, 2));
        assertThat(rows()).hasSize(4);
        assertThat(dayTime()).isEqualTo("-:4800");
    }

    @Test
    @DisplayName("번호 없는 일지 셋도 고른 것만큼만 — 빈 날에 한 번에 추가해도, 가운데를 건너뛰어도, 여러 번 보내도")
    void unnumberedThreeTimes() throws Exception {
        String a = unnumbered(timed(1, 40, A));
        ObjectNode request = requestOf(preview(a + a + a));
        choose(request, 1, "SKIP");
        choose(request, 2, "ADD");
        for (int i = 0; i < 2; i++) {
            send(request).andExpect(status().isCreated());
            assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:60x10", "2:2:60x10");
        }
        choose(request, 1, "ADD");
        for (int i = 0; i < 2; i++) {
            send(request).andExpect(status().isCreated());
            assertThat(rows()).hasSize(6);
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:2400", "3:-:2400");
        }
    }

    @Test
    @DisplayName("번호 없는 다른 일지가 같은 날 또 있어도 합치지 않고 묻는다 — 순서를 바꿔 다시 넣어도 늘지 않는다")
    void unnumberedOtherJournal() throws Exception {
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, B));
        assertThat(asked(a + b)).containsExactly("-", "번호 없는 일지가 같은 날 또 있어요");
        for (String text : List.of(a + b, a + b, b + a)) {
            ObjectNode request = requestOf(preview(text));
            choose(request, 1, "ADD");
            send(request).andExpect(status().isCreated());
            assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "2:1:80x5", "2:2:80x5");
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
        }
    }

    @Test
    @DisplayName("전에 두 배로 들어간 기록은 지우지도 고치지도 않는다 — 다시 넣어도 더 늘지 않는다")
    void doubledRecordsAreLeftAlone() throws Exception {
        String a = journal(1, A);
        ObjectNode doubled = requestOf(preview(a));
        ArrayNode exercises = (ArrayNode) doubled.get("days").get(0).get("exercises");
        exercises.add(exercises.get(0).deepCopy());
        send(doubled).andExpect(counts(0, 4, 0));
        List<Map<String, Object>> before = rawRows();
        save(a + "\n" + a).andExpect(counts(0, 0, 2));
        assertThat(rawRows()).isEqualTo(before);

        // 번호를 모르던 때 두 배로 들어간 것은 어느 쪽인지 몰라 묻는다
        jdbc.update("delete from workout_sessions where user_id = ?", userId);
        ((ObjectNode) doubled.get("days").get(0)).remove("sourceWorkoutId");
        send(doubled).andExpect(counts(0, 4, 0));
        before = rawRows();
        save(a + "\n" + a).andExpect(status().isConflict());
        assertThat(rawRows()).isEqualTo(before);

        // 번호 없는 글로 합쳐 넣었던 것은 같은 글을 다시 넣으면 알아본다
        ObjectNode request = requestOf(preview(unnumbered(a) + "\n" + unnumbered(a)));
        choose(request, 1, "ADD");
        send(request).andExpect(counts(0, 0, 2)).andExpect(counts(1, 0, 2));
        assertThat(rawRows()).isEqualTo(before);
    }

    // ── 세트가 똑같은 일지들은 운동 시간으로 가린다

    @Test
    @DisplayName("번호도 세트도 같고 시간만 다른 일지 — 시간이 같은 회차부터 짝짓는다. 어느 순서로 몇 번을 넣어도 40분·25분")
    void unnumberedJournalsKeepTheirTimes() throws Exception {
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, A));
        save(a).andExpect(counts(0, 2, 0));
        for (String text : List.of(b + a, b + a, a + b, b + a)) {
            sendAll(text).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
            assertThat(rows()).hasSize(4);
        }
        for (String text : List.of(a, b, unnumbered(journal(1, A)))) {
            save(text).andExpect(counts(0, 0, 2));
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
        }
    }

    @Test
    @DisplayName("시간만 다른 일지 셋을 어떤 순서로 다시 넣어도 회차와 시간이 그대로다")
    void threeUnnumberedTimesInAnyOrder() throws Exception {
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, A));
        String c = unnumbered(timed(3, 30, A));
        for (String text : List.of(a + b + c, c + b + a, b + c + a, b + a + c, c + a + b, a + c + b)) {
            sendAll(text).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500", "3:-:1800");
            assertThat(rows()).hasSize(6);
        }
    }

    @Test
    @DisplayName("시간을 모르던 회차는 다른 회차가 모두 짝지어져 하나만 남았을 때 채운다")
    void missingTimeIsFilledWhenOnlyOneIsLeft() throws Exception {
        String blank = unnumbered(journal(1, A));
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, A));
        sendAll(blank + b).andExpect(status().isCreated());
        assertThat(roundTimes()).containsExactly("1:-:-", "2:-:1500");
        for (String text : List.of(b + blank, blank + b, b)) {
            sendAll(text).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:-", "2:-:1500");
        }
        for (String text : List.of(b + a, a + b, b + a, b + blank, blank + b)) {
            sendAll(text).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
            assertThat(rows()).hasSize(4);
        }
    }

    @Test
    @DisplayName("어느 회차의 시간인지 알 수 없으면 채우지 않고 묻는다")
    void unclearTimeIsAsked() throws Exception {
        String blank = unnumbered(journal(1, A));
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, A));
        String unclear = "똑같은 기록이 이미 있는데 어느 것인지 알 수 없어요";

        // 시간을 모르는 회차가 둘
        sendAll(blank + blank).andExpect(status().isCreated());
        List<Map<String, Object>> before = rawRows();
        for (String text : List.of(a + b, b + a, a)) {
            sendAll(text).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.errors[0].field").value("days[0]"))
                    .andExpect(jsonPath("$.errors[0].reason").value(unclear));
        }
        ObjectNode request = requestOf(preview(a + b));
        choose(request, 0, "SKIP");
        choose(request, 1, "ADD");
        send(request).andExpect(status().isCreated());
        assertThat(roundTimes()).containsExactly("1:-:-", "2:-:-");
        assertThat(rawRows()).isEqualTo(before);

        // 시간을 모르는 회차 하나에 일지가 둘 — 첫 일지가 그 회차라고 하면 둘째만 새 회차로
        jdbc.update("delete from workout_sessions where user_id = ?", userId);
        save(blank).andExpect(counts(0, 2, 0));
        send(allAdded(a + b)).andExpect(status().isConflict());
        for (int i = 0; i < 2; i++) {
            send(request).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:-", "2:-:1500");
        }

        // 첫 일지가 새 회차라고 하면 남은 회차는 둘째 일지의 것이다
        jdbc.update("delete from workout_sessions where user_id = ?", userId);
        save(blank).andExpect(counts(0, 2, 0));
        choose(request, 0, "ADD");
        for (int i = 0; i < 2; i++) {
            send(request).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:1500", "2:-:2400");
        }
    }

    @Test
    @DisplayName("시간을 모르는 회차가 둘이면 시간 없는 일지가 하나를 차지해도 남은 회차의 시간을 짐작하지 않는다")
    void twoMissingTimesAreNotGuessed() throws Exception {
        String blank = unnumbered(journal(1, A));
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, A));
        sendAll(blank + blank).andExpect(status().isCreated());
        sendAll(b + blank).andExpect(status().isConflict());
        for (int i = 0; i < 2; i++) {
            sendAll(blank + b).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:-", "2:-:-");
        }
        for (int i = 0; i < 2; i++) {
            sendAll(blank + a + b).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:-", "2:-:-", "3:-:1500");
            assertThat(rows()).hasSize(6);
        }
    }

    @Test
    @DisplayName("같은 요청을 다시 보내도 결과가 같다 — 새 회차로 넣고 남은 일지가 여럿이어도 글에 있는 시간이 하나씩 놓인다")
    void sameRequestTwiceGivesTheSameResult() throws Exception {
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, A));
        String c = unnumbered(timed(3, 30, A));
        save(unnumbered(journal(1, A))).andExpect(counts(0, 2, 0));
        ObjectNode request = allAdded(a + b + c);
        send(request).andExpect(status().isConflict());
        choose(request, 0, "ADD");
        for (int i = 0; i < 2; i++) {
            send(request).andExpect(status().isCreated());
            assertThat(roundTimes()).containsExactly("1:-:1500", "2:-:2400", "3:-:1800");
            assertThat(rows()).hasSize(6);
        }
        sendAll(c + b + a).andExpect(status().isCreated());
        assertThat(roundTimes()).containsExactly("1:-:1500", "2:-:2400", "3:-:1800");
    }

    @Test
    @DisplayName("번호 없이 세트가 같아도 시간이 다르면 같은 일지로 단정하지 않고 묻는다")
    void otherTimeIsAsked() throws Exception {
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, A));
        save(a).andExpect(counts(0, 2, 0));
        save(b).andExpect(status().isConflict())
                .andExpect(jsonPath("$.errors[0].reason").value("전에 가져온 기록과 운동 시간이 달라요"));
        ObjectNode request = requestOf(preview(b));
        choose(request, 0, "SKIP");
        send(request).andExpect(status().isCreated());
        assertThat(roundTimes()).containsExactly("1:-:2400");

        choose(request, 0, "ADD");
        for (int i = 0; i < 2; i++) {
            send(request).andExpect(counts(0, i == 0 ? 2 : 0, i == 0 ? 0 : 2));
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
        }
        save(b).andExpect(counts(0, 0, 2));
    }

    @Test
    @DisplayName("번호를 쓰기 전에 가져온 기록도 시간으로 가린다 — 세트가 같은 두 일지를 어느 순서로 넣어도")
    void legacyRecordIsFoundByTime() throws Exception {
        String a = timed(1, 40, A);
        String b = timed(2, 25, A);
        for (String text : List.of(a + b, b + a)) {
            jdbc.update("delete from workout_sessions where user_id = ?", userId);
            saveWithoutNumbers(a);
            save(b).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.errors[0].reason").value("전에 가져온 기록과 운동 시간이 달라요"));
            for (int i = 0; i < 2; i++) {
                save(text).andExpect(status().isCreated());
                assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500");
                assertThat(rows()).hasSize(4);
            }
        }
    }

    @Test
    @DisplayName("시간으로 짝지어도 앱에서 지운 세트를 되살리거나, 직접 기록한 회차·고친 시간을 바꾸지 않는다")
    void matchingByTimeChangesNothingElse() throws Exception {
        String a = unnumbered(timed(1, 40, A));
        String b = unnumbered(timed(2, 25, A));
        sendAll(a + b).andExpect(status().isCreated());
        long sessionId = count("select id from workout_sessions where user_id = ?");
        addManual(sessionId, 3);
        addManual(sessionId, 3);
        recordedFrom(3, "19:00");
        overrideDuration(3000);
        jdbc.update("delete from workout_sets where round_no = 2 and set_no = 1 and session_id = ?", sessionId);
        List<Map<String, Object>> before = rawRows();
        for (String text : List.of(b + a, a + b)) {
            sendAll(text).andExpect(status().isCreated());
            assertThat(rawRows()).isEqualTo(before);
            assertThat(roundTimes()).containsExactly("1:-:2400", "2:-:1500", "3:19:00:690");
            assertThat(dayTime()).isEqualTo("-:3000");
        }

        // API로 50분이라고 고친 것을 V26이 옮긴 꼴
        jdbc.update("delete from workout_sessions where user_id = ?", userId);
        save(a).andExpect(counts(0, 2, 0));
        setMinutes("{1:50}");
        save(a).andExpect(status().isConflict());
        assertThat(roundTimes()).containsExactly("1:-:3000");
    }

    @Test
    @DisplayName("메모에 인용한 일지 제목은 새 일지가 아니다 — 그 뒤의 운동도 제 날짜에 남는다")
    void quotedTitleIsNotAJournal() throws Exception {
        for (String memo : List.of("메모: %s 바디캘린더 2번째 운동 일지 참고", "메모: %s 바디캘린더 2번째 운동 일지")) {
            jdbc.update("delete from workout_sessions where user_id = ?", userId);
            String text = journal(1, A) + "\n" + memo.formatted(day.minusDays(1)) + "\n\n푸시다운\n1세트 20kg 12회\n";
            save(text).andExpect(status().isCreated()).andExpect(jsonPath("$.days.length()").value(1));
            assertThat(jdbc.queryForList("select performed_on::text from workout_sessions where user_id = ?", String.class,
                    userId)).containsExactly(day.toString());
            assertThat(rows()).containsExactly("1:1:60x10", "1:2:60x10", "1:1:20x12");
        }
    }

    @Test
    @DisplayName("줄바꿈 없이 붙거나 제목 뒤에 다른 말이 있어도 두 날의 날짜·세트·시간이 그대로 저장된다")
    void gluedJournalWithTailIsSaved() throws Exception {
        for (String gap : List.of("\n\n", "")) {
            for (String tail : List.of("", " (공유)")) {
                jdbc.update("delete from workout_sessions where user_id = ?", userId);
                String second = journal(day.plusDays(1), 2, "1세트 20kg 12회")
                        .replaceFirst("운동 일지", "운동 일지" + tail + "\n\n가슴1\n\n자유 운동 20분");
                save(timed(1, 40, A).strip() + gap + second).andExpect(status().isCreated())
                        .andExpect(jsonPath("$.days.length()").value(2));
                assertThat(jdbc.queryForList("""
                        select s.performed_on || ' ' || array_to_string(s.imported_minutes, ',') || ' '
                               || string_agg(trim_scale(w.weight_kg) || 'x' || w.reps, ',' order by w.recorded_at, w.id)
                        from workout_sessions s join workout_sets w on w.session_id = s.id
                        where s.user_id = ? group by s.id order by s.performed_on""", String.class, userId))
                        .containsExactly(day + " 1:40 60x10,60x10", day.plusDays(1) + " 1:20 20x12");
            }
        }
    }

    // ── RIR (결정 기록 D-44)

    @Test
    @DisplayName("가져온 세트는 실패 세트여도 RIR이 비어 있다. 나중에 적은 RIR은 같은 일지를 다시 가져와도 그대로다")
    void importedSetsHaveNoRir() throws Exception {
        String text = journal(1, "1세트 60kg 10회", "실패 60kg 5/10회");
        save(text).andExpect(counts(0, 2, 0));
        assertThat(rirRows()).containsExactly("null:null:false:null", "10:null:false:null");

        String[] edits = {"{\"manualRir\":3}", "{\"toFailure\":true}"};
        for (int i = 0; i < edits.length; i++) {
            Map<String, Object> set = rawRows().get(i);
            mvc.perform(patch("/api/v1/workout-sessions/" + set.get("session_id") + "/sets/" + set.get("id"))
                            .header(HttpHeaders.AUTHORIZATION, me).contentType(MediaType.APPLICATION_JSON).content(edits[i]))
                    .andExpect(status().isOk());
        }
        List<Map<String, Object>> before = rawRows();

        save(text).andExpect(counts(0, 0, 2));
        assertThat(rirRows()).containsExactly("null:3:false:3", "10:null:true:0");
        assertThat(rawRows()).isEqualTo(before);
    }

    // ── 도우미

    /** 세트마다 "실패 목표:적은 RIR:실패로 표시했는지:적용되는 RIR" */
    private List<String> rirRows() throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode set : om.readTree(day()).at("/exercises/0/sets")) {
            out.add(set.get("targetReps") + ":" + set.get("manualRir") + ":" + set.get("toFailure") + ":"
                    + set.get("effectiveRir"));
        }
        return out;
    }

    /** 번호 없는 일지가 또 나오면 모두 "새 회차로 추가"를 고른 요청 */
    private ObjectNode allAdded(String text) throws Exception {
        ObjectNode request = requestOf(preview(text));
        for (int i = 1; i < request.get("days").size(); i++) {
            choose(request, i, "ADD");
        }
        return request;
    }

    private ResultActions sendAll(String text) throws Exception {
        return send(allAdded(text));
    }

    private static String unnumbered(String journal) {
        return journal.replaceFirst(" \\d+번째", "");
    }

    /** 미리보기에서 일지마다 묻는 까닭. 없으면 - */
    private List<String> asked(String text) throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode each : om.readTree(preview(text)).get("days")) {
            out.add(each.get("conflict").isNull() ? "-" : each.get("conflict").asString());
        }
        return out;
    }

    private ResultActions readAnyway(String text) throws Exception {
        ObjectNode body = om.createObjectNode();
        body.put("text", text);
        return mvc.perform(post("/api/v1/imports/preview").header(HttpHeaders.AUTHORIZATION, me)
                .contentType(MediaType.APPLICATION_JSON).content(om.writeValueAsString(body)));
    }

    /** 벤치프레스가 아닌 한 세트짜리 일지 */
    private String curls(int number, int minutes) {
        return timed(number, minutes, "1세트 20kg 12회").replace("벤치 프레스: 바벨", "푸시다운");
    }

    private void setMinutes(String value) {
        jdbc.update("update workout_sessions set imported_minutes = ?::text[], duration_override_sec = null"
                + " where user_id = ?", value, userId);
    }

    /** 요약 줄에 {@code N분}이 있는 일지 */
    private String timed(int number, int minutes, String... setLines) {
        return day + " 바디캘린더 " + number + "번째 운동 일지\n\n자유 운동 " + minutes + "분\n\n벤치 프레스: 바벨\n"
                + String.join("\n", setLines) + "\n";
    }

    /** 회차마다 "회차:시작 시각:초". 없으면 - */
    private List<String> roundTimes() throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode round : om.readTree(day()).get("rounds")) {
            out.add(round.get("round").asInt() + ":" + timeOf(round, "durationSec"));
        }
        return out;
    }

    private String dayTime() throws Exception {
        return timeOf(om.readTree(day()), "effectiveDurationSec");
    }

    private String timeOf(JsonNode node, String duration) {
        JsonNode started = node.get("startedAt");
        JsonNode seconds = node.get(duration);
        return (started.isNull() ? "-" : OffsetDateTime.parse(started.asString())
                .atZoneSameInstant(clock.getZone()).toLocalTime().toString())
                + ":" + (seconds.isNull() ? "-" : seconds.asString());
    }

    /** 그 회차에 직접 기록한 세트를 그날 그 시각부터 10분 간격으로 한 것으로 */
    private void recordedFrom(int round, String time) {
        List<Long> ids = jdbc.queryForList("select w.id from workout_sets w join workout_sessions s on s.id = w.session_id"
                + " where s.user_id = ? and w.round_no = ? and substring(w.client_set_id::text from 15 for 1) = '4'"
                + " order by w.id", Long.class, userId, round);
        for (int i = 0; i < ids.size(); i++) {
            jdbc.update("update workout_sets set recorded_at = ? where id = ?",
                    day.atTime(LocalTime.parse(time)).atZone(clock.getZone()).toOffsetDateTime().plusMinutes(10L * i),
                    ids.get(i));
        }
    }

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

    /** 번호를 모르던 때는 같은 날짜를 한 날로 합쳤다 — 벤치프레스가 두 번 나오는 하루 */
    private void saveMergedWithoutNumbers() throws Exception {
        ObjectNode request = requestOf(preview(journal(1, A) + "\n" + journal(2, B)));
        ArrayNode days = (ArrayNode) request.get("days");
        ((ArrayNode) days.get(0).get("exercises")).addAll((ArrayNode) days.get(1).get("exercises"));
        days.remove(1);
        ((ObjectNode) days.get(0)).remove("sourceWorkoutId");
        send(request).andExpect(counts(0, 4, 0));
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

    /** 하루 시간 직접 고치기. 0이면 보정 해제 */
    private void overrideDuration(int seconds) throws Exception {
        long id = count("select id from workout_sessions where user_id = ?");
        mvc.perform(patch("/api/v1/workout-sessions/" + id).header(HttpHeaders.AUTHORIZATION, me)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"durationOverrideSec\":" + seconds + "}"))
                .andExpect(status().isOk());
    }

    /** 그날 기록 상세 */
    private String day() throws Exception {
        long id = count("select id from workout_sessions where user_id = ?");
        return mvc.perform(get("/api/v1/workout-sessions/" + id).header(HttpHeaders.AUTHORIZATION, me))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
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

    private long bench() {
        return jdbc.queryForObject(
                "select id from exercises where owner_id is null and name_ko = '바벨 벤치프레스'", Long.class);
    }

    private void addManual(long sessionId, int round) throws Exception {
        long bench = bench();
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
