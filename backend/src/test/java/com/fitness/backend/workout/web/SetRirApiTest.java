package com.fitness.backend.workout.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.auth.service.AuthService.AuthResult;
import com.fitness.backend.user.repository.UserRepository;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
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

/**
 * 세트별 RIR(V27, 결정 기록 D-44). 응답의 세 값을 {@code "적은 값/실패 표시/적용되는 값"}으로 견준다 — {@code "2/true/0"}은 2를
 * 적어 둔 채 실패로 표시해 0이 적용되는 세트다. 견줄 때마다 세 칸이 응답에 있는지도 본다.
 *
 * <p>거절된 요청이 DB에 아무것도 남기지 않는지, 응답이 저장된 것과 같은지 봐야 해서 테스트에 트랜잭션을 걸지 않는다. 만든 계정은
 * 끝나고 지운다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SetRirApiTest {

    private static final String MARK = "\"toFailure\":true";
    private static final String EFFECTIVE = "\"effectiveRir\":(null|\\d)";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper om;
    @Autowired AuthService authService;
    @Autowired UserRepository userRepository;
    @Autowired JdbcTemplate jdbc;
    @Autowired Clock clock;

    private final List<Long> users = new ArrayList<>();
    private String me;
    private long session;
    private long bench;
    private long plank;

    @BeforeEach
    void setUp() throws Exception {
        me = signUp();
        session = openDay(me);
        bench = idOf("바벨 벤치프레스");
        plank = jdbc.queryForObject("select id from exercises where owner_id is null and measure_type = 'TIME' "
                + "order by id limit 1", Long.class);
    }

    @AfterEach
    void cleanUp() {
        userRepository.deleteAllById(users);
    }

    // ── 저장과 읽기

    @ParameterizedTest(name = "{0} → {1}")
    @CsvSource(delimiter = '|', value = {
            "\"weightKg\":60                       | null/false/null",
            "\"weightKg\":60,\"manualRir\":null    | null/false/null",
            "\"weightKg\":60,\"manualRir\":0       | 0/false/0",
            "\"weightKg\":60,\"manualRir\":1       | 1/false/1",
            "\"weightKg\":60,\"manualRir\":2       | 2/false/2",
            "\"weightKg\":60,\"manualRir\":3       | 3/false/3",
            "\"weightKg\":60,\"manualRir\":4       | 4/false/4",
            "\"weightKg\":60,\"toFailure\":false   | null/false/null",
            "\"weightKg\":60,\"toFailure\":null    | null/false/null",
            "\"weightKg\":60,\"manualRir\":3,\"round\":2 | 3/false/3",
            // 서버가 계산하는 값이라 보내도 쓰지 않는다
            "\"weightKg\":60,\"manualRir\":2,\"effectiveRir\":4 | 2/false/2",
            "\"weightKg\":60,\"effectiveRir\":4   | null/false/null",
            // 실패 세트 — 표시해야 0이다. 표시하지 않는 예전 화면의 실패는 비어 있다
            "\"weightKg\":60,\"targetReps\":12,\"toFailure\":true | null/true/0",
            "\"weightKg\":60,\"targetReps\":12 | null/false/null",
            // 다시 체크한 세트는 적어 둔 값을 함께 보낸다. 지금 적용되지 않아도 저장해 둔다
            "\"weightKg\":60,\"targetReps\":12,\"toFailure\":true,\"manualRir\":2 | 2/true/0",
            "\"weightKg\":60,\"isWarmup\":true,\"manualRir\":2 | 2/false/null",
    })
    @DisplayName("저장한 값이 응답·하루 기록·DB에서 같다")
    void create(String fields, String expected) throws Exception {
        JsonNode created = json(add(bench, "\"reps\":10," + fields).andExpect(status().isCreated()));

        assertThat(rir(created)).isEqualTo(expected);
        assertThat(rirInDay(created)).isEqualTo(expected);
        assertThat(stored(created)).isEqualTo(expected.substring(0, expected.lastIndexOf('/')));
    }

    @Test
    @DisplayName("횟수로 재는 종목은 모두 받고, 시간 종목과 GTG는 저장하지 않는다 — 기록은 그대로 저장된다")
    void onlyWhereRirMakesSense() throws Exception {
        for (String name : List.of("평행봉 딥스", "어시스트 풀업 머신", "바벨 벤치프레스")) {
            assertThat(rir(json(add(idOf(name), "\"weightKg\":20,\"reps\":10,\"manualRir\":3")
                    .andExpect(status().isCreated())))).as(name).isEqualTo("3/false/3");
        }

        JsonNode timed = json(add(plank, "\"durationSec\":60,\"manualRir\":2," + MARK).andExpect(status().isCreated()));
        JsonNode gtg = json(add(bench, "\"weightKg\":40,\"reps\":5,\"round\":0,\"manualRir\":2," + MARK)
                .andExpect(status().isCreated()));
        JsonNode gtgFailure = json(add(bench, "\"weightKg\":40,\"reps\":5,\"round\":0,\"targetReps\":8," + MARK)
                .andExpect(status().isCreated()));
        for (JsonNode set : List.of(timed, gtg, gtgFailure)) {
            assertThat(rir(set)).isEqualTo("null/false/null");
            assertThat(rir(edit(set, "{\"manualRir\":2," + MARK + "}"))).isEqualTo("null/false/null");
            assertThat(stored(set)).isEqualTo("null/false");
        }
        assertThat(gtgFailure.get("targetReps").asInt()).isEqualTo(8);
        // 시간 종목이 실패 세트가 되지 않는 것은 그대로다
        add(plank, "\"durationSec\":60,\"targetReps\":10," + MARK).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("횟수로 재지 않는 종목은 실패 세트로 둘 수 없습니다."));
    }

    @Test
    @DisplayName("같은 clientSetId가 다시 오면 처음 저장한 RIR을 돌려주고 바꾸지 않는다")
    void duplicateKeepsFirst() throws Exception {
        String body = "{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + bench
                + ",\"weightKg\":60,\"reps\":10,\"manualRir\":%s}";
        JsonNode first = json(addRaw(body.formatted("2")).andExpect(status().isCreated()));
        for (String again : List.of("3", "null")) {
            JsonNode second = json(addRaw(body.formatted(again)).andExpect(status().isOk()));
            assertThat(second).isEqualTo(first);
        }
        assertThat(stored(first)).isEqualTo("2/false");
    }

    // ── 고치기

    @Test
    @DisplayName("보내지 않으면 그대로, null이면 지우고, 0은 0이다")
    void missingNullZero() throws Exception {
        JsonNode set = normal("2");

        JsonNode heavier = edit(set, "{\"weightKg\":85}");
        assertThat(rir(heavier)).isEqualTo("2/false/2");
        assertThat(heavier.get("weightKg").asInt()).isEqualTo(85);
        assertThat(rir(edit(set, "{\"manualRir\":0}"))).isEqualTo("0/false/0");
        assertThat(rir(edit(set, "{\"reps\":9}"))).isEqualTo("0/false/0");
        JsonNode cleared = edit(set, "{\"manualRir\":null,\"reps\":8}");
        assertThat(rir(cleared)).isEqualTo("null/false/null");
        assertThat(cleared.get("reps").asInt()).isEqualTo(8);
        assertThat(rir(edit(set, "{\"manualRir\":4}"))).isEqualTo("4/false/4");
        assertThat(rirInDay(set)).isEqualTo("4/false/4");
    }

    @Test
    @DisplayName("RIR만 고치면 다른 값은 하나도 바뀌지 않는다 — 저장 시각도")
    void nothingElseChanges() throws Exception {
        JsonNode set = json(add(idOf("어시스트 풀업 머신"),
                "\"weightKg\":20,\"reps\":10,\"bodyWeightKg\":70,\"round\":2").andExpect(status().isCreated()));
        Map<String, Object> before = row(set);
        for (String value : List.of("2", "0", "null", "4")) {
            edit(set, "{\"manualRir\":" + value + "}");
            Map<String, Object> after = row(set);
            assertThat(after.remove("manual_rir")).isEqualTo(value.equals("null") ? null : Integer.valueOf(value));
            Map<String, Object> rest = row(set);
            rest.remove("manual_rir");
            before.remove("manual_rir");
            assertThat(rest).isEqualTo(before);
        }

        JsonNode both = edit(set, "{\"bodyWeightKg\":72.5,\"manualRir\":1}");
        assertThat(both.get("bodyWeightKg").asString()).startsWith("72.5");
        assertThat(rir(both)).isEqualTo("1/false/1");
    }

    // ── 실패 세트

    @Test
    @DisplayName("실패로 표시하면 0이 적용되고, 무엇을 고치거나 false를 보내도 풀리지 않는다. 일반 세트로 되돌리면 적어 둔 값이 돌아온다")
    void failureKeepsZeroUntilCleared() throws Exception {
        for (String manual : List.of("2", "0", "null")) {
            JsonNode set = normal(manual);
            assertThat(rir(edit(set, "{\"targetReps\":12," + MARK + "}"))).isEqualTo(manual + "/true/0");
            for (String change : List.of("\"toFailure\":false", "\"toFailure\":null", "\"weightKg\":62.5",
                    "\"reps\":9", "\"targetReps\":13", "\"isWarmup\":false", "\"targetReps\":14,\"toFailure\":false")) {
                assertThat(rir(edit(set, "{" + change + "}"))).as(change).isEqualTo(manual + "/true/0");
            }
            assertThat(rirInDay(set)).isEqualTo(manual + "/true/0");

            assertThat(rir(edit(set, "{\"targetReps\":0}"))).isEqualTo(manual + "/false/" + manual);
            // 표시하지 않고 다시 실패가 되면 이어받지 않는다
            assertThat(rir(edit(set, "{\"targetReps\":12}"))).isEqualTo(manual + "/false/null");
            assertThat(rir(edit(set, "{" + MARK + "}"))).isEqualTo(manual + "/true/0");
        }
    }

    @Test
    @DisplayName("이 기능 전의 실패 세트는 고쳐도 비어 있다. 사용자가 실패로 표시해야 0이 된다")
    void legacyFailureStaysUnknown() throws Exception {
        JsonNode set = legacyFailure();
        assertThat(rirInDay(set)).isEqualTo("null/false/null");
        for (String change : List.of("\"weightKg\":65", "\"reps\":7", "\"targetReps\":11", "\"toFailure\":false")) {
            assertThat(rir(edit(set, "{" + change + "}"))).as(change).isEqualTo("null/false/null");
        }
        assertThat(rir(edit(set, "{" + MARK + "}"))).isEqualTo("null/true/0");

        JsonNode turned = legacyFailure();
        edit(turned, "{\"targetReps\":0}");
        assertThat(rir(edit(turned, "{\"targetReps\":12," + MARK + "}"))).isEqualTo("null/true/0");
    }

    @Test
    @DisplayName("이 칸을 모르는 서버가 실패를 지워 표시만 남은 세트는 일반 세트로 읽고, 다시 실패가 되어도 0이 되지 않는다")
    void markLeftByOlderServer() throws Exception {
        JsonNode set = normal("3");
        jdbc.update("update workout_sets set to_failure = true where id = ?", set.get("id").asLong());

        assertThat(rirInDay(set)).isEqualTo("3/false/3");
        assertThat(rir(edit(set, "{\"targetReps\":12}"))).isEqualTo("3/false/null");
        assertThat(stored(set)).isEqualTo("3/false");
    }

    @Test
    @DisplayName("실패 세트가 아닌데 실패로 표시하면 400이고, 함께 보낸 값도 저장하지 않는다")
    void markNeedsFailure() throws Exception {
        for (String fields : List.of(MARK, "\"isWarmup\":true," + MARK)) {
            add(bench, "\"weightKg\":60,\"reps\":10," + fields).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("INVALID_MEASURE_INPUT"));
        }
        assertThat(sets()).isEmpty();

        JsonNode failure = json(add(bench, "\"weightKg\":60,\"reps\":10,\"targetReps\":12").andExpect(status().isCreated()));
        JsonNode set = normal("2");
        refused(set, "{\"weightKg\":90,\"manualRir\":1," + MARK + "}");
        refused(set, "{\"weightKg\":90,\"isWarmup\":true," + MARK + "}");
        refused(failure, "{\"weightKg\":90,\"targetReps\":0," + MARK + "}");
        refused(failure, "{\"weightKg\":90,\"isWarmup\":true," + MARK + "}");
    }

    // ── 적어 둔 값

    @ParameterizedTest(name = "{0} → {1}: {2}")
    @CsvSource(delimiter = '|', value = {
            "normal  | {}                                        | 3/false/3",
            "normal  | {\"targetReps\":12,\"toFailure\":true}      | 3/true/0",
            "normal  | {\"isWarmup\":true}                       | 3/false/null",
            "failure | {\"targetReps\":0}                        | 3/false/3",
            "warmup  | {\"isWarmup\":false}                      | 3/false/3",
            // 고치기 전에도 후에도 일반 세트가 아니면 적어 둔 값을 지킨다
            "failure | {}                                        | 2/true/0",
            "warmup  | {}                                        | 2/false/null",
            "failure | {\"isWarmup\":true}                       | 2/false/null",
            "warmup  | {\"isWarmup\":false,\"targetReps\":12,\"toFailure\":true} | 2/true/0",
    })
    @DisplayName("적어 둔 값은 고치기 전이나 후에 일반 세트일 때만 바뀐다. 함께 보낸 다른 값은 저장된다")
    void manualRirWhileHidden(String kind, String change, String expected) throws Exception {
        for (String value : List.of("3", "null")) {
            JsonNode set = normal("2");
            if (!kind.equals("normal")) {
                edit(set, kind.equals("failure") ? "{\"targetReps\":12," + MARK + "}" : "{\"isWarmup\":true}");
            }
            String body = change.substring(0, change.length() - 1) + (change.equals("{}") ? "" : ",")
                    + "\"weightKg\":77,\"manualRir\":" + value + "}";
            JsonNode edited = edit(set, body);

            String wanted = expected.replace("3", value);
            assertThat(rir(edited)).as(body).isEqualTo(wanted);
            assertThat(rirInDay(set)).as(body).isEqualTo(wanted);
            assertThat(edited.get("weightKg").asInt()).isEqualTo(77);
        }
    }

    @Test
    @DisplayName("실패·워밍업으로 바꿨다가 되돌리면 적어 둔 값이 돌아온다")
    void manualRirComesBack() throws Exception {
        JsonNode set = normal("2");
        assertThat(rir(edit(set, "{\"isWarmup\":true}"))).isEqualTo("2/false/null");
        assertThat(rir(edit(set, "{\"isWarmup\":false,\"targetReps\":12," + MARK + "}"))).isEqualTo("2/true/0");
        assertThat(rir(edit(set, "{\"isWarmup\":true}"))).isEqualTo("2/false/null");
        assertThat(rir(edit(set, "{\"isWarmup\":false}"))).isEqualTo("2/false/2");
    }

    // ── 잘못된 요청

    @ParameterizedTest
    @ValueSource(strings = {"-1", "5", "32768", "99999999999999999999", "0.5", "2.7", "2.0", "2e0", "\"2\"", "\"4+\"",
            "\"\"", "\" \"", "true", "false", "[]", "[2]", "{}", "{\"value\":2}"})
    @DisplayName("0~4의 정수와 null이 아니면 400이고 아무것도 저장하지 않는다. RIR을 두지 않는 세트도 같다")
    void rejectsMalformedRir(String value) throws Exception {
        rejectsEverywhere("\"manualRir\":" + value);
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "1", "2", "1.0", "\"true\"", "\"false\"", "\"1\"", "\"\"", "[]", "[true]", "{}"})
    @DisplayName("실패 표시는 true·false·null만 받는다")
    void rejectsMalformedMark(String value) throws Exception {
        rejectsEverywhere("\"toFailure\":" + value);
    }

    @Test
    @DisplayName("남의 세트와 다른 날의 세트는 고칠 수 없다")
    void ownSetsOnly() throws Exception {
        JsonNode set = normal("2");
        Map<String, Object> before = row(set);
        long id = set.get("id").asLong();
        String other = signUp();
        long otherSession = openDay(other);

        patchAs(other, session, id, "{\"manualRir\":4}").andExpect(status().isNotFound());
        patchAs(other, otherSession, id, "{\"manualRir\":4}").andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/workout-sessions/" + session).header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isNotFound());
        assertThat(row(set)).isEqualTo(before);
    }

    // ── 다른 기능

    @Test
    @DisplayName("RIR을 적거나 고쳐도 분석·통계·목록의 응답은 그대로다. 종목 기록과 직전 기록은 적용되는 RIR만 바뀐다")
    void otherResponsesUnchanged() throws Exception {
        List<JsonNode> all = List.of(normal("null"), normal("null"), legacyFailure());
        List<String> paths = List.of("/api/v1/analysis/muscle-volume", "/api/v1/analysis/balance",
                "/api/v1/analysis/recovery", "/api/v1/stats/one-rm-trend?exerciseId=" + bench,
                "/api/v1/stats/session-intensity/" + session, "/api/v1/workout-sessions");
        List<String> records = List.of("/api/v1/exercises/" + bench + "/last-performance",
                "/api/v1/exercises/" + bench + "/history");
        List<String> before = bodies(paths);
        List<String> recordsBefore = bodies(records);

        edit(all.get(0), "{\"manualRir\":0}");
        edit(all.get(1), "{\"manualRir\":4}");
        edit(all.get(2), "{" + MARK + "}");

        assertThat(bodies(paths)).isEqualTo(before);
        assertThat(String.join("", before)).doesNotContain("manualRir", "toFailure", "effectiveRir");
        List<String> recordsAfter = bodies(records);
        for (int i = 0; i < records.size(); i++) {
            assertThat(rirs(recordsBefore.get(i))).containsExactly("null", "null", "null");
            assertThat(rirs(recordsAfter.get(i))).containsExactly("0", "4", "0");
            assertThat(recordsAfter.get(i).replaceAll(EFFECTIVE, "")).isEqualTo(recordsBefore.get(i).replaceAll(EFFECTIVE, ""))
                    .doesNotContain("manualRir", "toFailure");
        }
    }

    private static List<String> rirs(String body) {
        return Pattern.compile(EFFECTIVE).matcher(body).results().map(found -> found.group(1)).toList();
    }

    @Test
    @DisplayName("API 문서에도 보내는 RIR은 0~4의 정수나 null이다 — 받는 쪽의 객체가 드러나지 않는다")
    void apiDocs() throws Exception {
        JsonNode schemas = json(mvc.perform(get("/v3/api-docs")).andExpect(status().isOk())).at("/components/schemas");
        assertThat(schemas.has("RirInput")).isFalse();
        for (String request : List.of("CreateSetRequest", "UpdateSetRequest")) {
            JsonNode properties = schemas.get(request).get("properties");
            JsonNode manual = properties.get("manualRir");
            assertThat(manual.has("$ref")).isFalse();
            assertThat(manual.get("type").toString()).isEqualTo("[\"integer\",\"null\"]");
            assertThat(manual.get("minimum").asInt()).isZero();
            assertThat(manual.get("maximum").asInt()).isEqualTo(4);
            // null도 받는다. 보내지 않은 것과 같다
            assertThat(properties.get("toFailure").get("type").toString()).isEqualTo("[\"boolean\",\"null\"]");
            assertThat(properties.has("effectiveRir")).isFalse();
            assertThat(requiredOf(schemas, request)).doesNotContain("manualRir", "toFailure");
        }
        for (String response : List.of("SetResponse", "SetInGroup")) {
            JsonNode properties = schemas.get(response).get("properties");
            assertThat(properties.get("manualRir").get("type").toString()).isEqualTo("[\"integer\",\"null\"]");
            assertThat(properties.get("effectiveRir").get("type").toString()).isEqualTo("[\"integer\",\"null\"]");
            assertThat(properties.get("toFailure").get("type").toString()).isEqualTo("\"boolean\"");
            // null일 수 있다는 것과 칸이 없을 수 있다는 것은 다르다. 응답에는 세 칸이 늘 있다
            assertThat(requiredOf(schemas, response)).containsExactlyInAnyOrder("manualRir", "toFailure", "effectiveRir");
        }
        for (String response : List.of("LastPerformanceSet", "ExerciseHistorySet")) {
            JsonNode properties = schemas.get(response).get("properties");
            assertThat(properties.get("effectiveRir").get("type").toString()).isEqualTo("[\"integer\",\"null\"]");
            assertThat(properties.has("manualRir") || properties.has("toFailure")).isFalse();
            assertThat(requiredOf(schemas, response)).containsExactly("effectiveRir");
        }
        // 설정 둘은 응답에 늘 있고, 요청에서는 보내지 않아도 된다(결정 기록 D-46)
        for (String setting : List.of("rirQuickInput", "rirLastReference")) {
            assertThat(schemas.at("/MeResponse/properties/" + setting + "/type").toString()).isEqualTo("\"boolean\"");
            assertThat(schemas.at("/UpdateMeRequest/properties/" + setting + "/type").toString())
                    .isEqualTo("[\"boolean\",\"null\"]");
            assertThat(requiredOf(schemas, "MeResponse")).contains(setting);
            assertThat(requiredOf(schemas, "UpdateMeRequest")).doesNotContain(setting);
        }
    }

    // ── 도우미

    /** 저장과 고치기에서, RIR을 두는 세트와 두지 않는 세트 모두 */
    private void rejectsEverywhere(String field) throws Exception {
        List<String> targets = List.of(
                "{\"exerciseId\":" + bench + ",\"weightKg\":60,\"reps\":10",
                "{\"exerciseId\":" + bench + ",\"weightKg\":60,\"reps\":10,\"targetReps\":12",
                "{\"exerciseId\":" + bench + ",\"weightKg\":60,\"reps\":10,\"round\":0",
                "{\"exerciseId\":" + plank + ",\"durationSec\":60");
        for (String target : targets) {
            String body = target + ",\"clientSetId\":\"" + UUID.randomUUID() + "\"";
            addRaw(body + "," + field + "}").andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
            assertThat(sets()).isEmpty();

            JsonNode set = json(addRaw(body + "}").andExpect(status().isCreated()));
            refused(set, "{\"weightKg\":99,\"reps\":3,\"durationSec\":5," + field + "}");
            jdbc.update("delete from workout_sets where session_id = ?", session);
        }
    }

    private void refused(JsonNode set, String body) throws Exception {
        Map<String, Object> before = row(set);
        patchAs(me, session, set.get("id").asLong(), body).andExpect(status().isBadRequest());
        assertThat(row(set)).as(body).isEqualTo(before);
    }

    private JsonNode normal(String manualRir) throws Exception {
        return json(add(bench, "\"weightKg\":60,\"reps\":10,\"manualRir\":" + manualRir).andExpect(status().isCreated()));
    }

    /** V27 전에 저장한 실패 세트. 두 칸은 V27이 채운 기본값이다 */
    private JsonNode legacyFailure() throws Exception {
        JsonNode set = normal("null");
        jdbc.update("update workout_sets set target_reps = 12 where id = ?", set.get("id").asLong());
        return set;
    }

    private JsonNode edit(JsonNode set, String body) throws Exception {
        return json(patchAs(me, session, set.get("id").asLong(), body).andExpect(status().isOk()));
    }

    private static String rir(JsonNode set) {
        for (String key : List.of("manualRir", "toFailure", "effectiveRir")) {
            assertThat(set.has(key)).as("응답에 " + key + "가 있다").isTrue();
        }
        return set.get("manualRir") + "/" + set.get("toFailure") + "/" + set.get("effectiveRir");
    }

    private String rirInDay(JsonNode set) throws Exception {
        for (JsonNode group : json(mvc.perform(get("/api/v1/workout-sessions/" + session)
                .header(HttpHeaders.AUTHORIZATION, me)).andExpect(status().isOk())).get("exercises")) {
            for (JsonNode each : group.get("sets")) {
                if (each.get("id").equals(set.get("id"))) {
                    return rir(each);
                }
            }
        }
        throw new AssertionError("하루 기록에 세트가 없다");
    }

    private String stored(JsonNode set) {
        Map<String, Object> row = row(set);
        return row.get("manual_rir") + "/" + row.get("to_failure");
    }

    private Map<String, Object> row(JsonNode set) {
        return jdbc.queryForMap("select * from workout_sets where id = ?", set.get("id").asLong());
    }

    private List<Map<String, Object>> sets() {
        return jdbc.queryForList("select * from workout_sets where session_id = ?", session);
    }

    private List<String> bodies(List<String> paths) throws Exception {
        List<String> out = new ArrayList<>();
        for (String path : paths) {
            out.add(mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, me)).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        }
        return out;
    }

    private static List<String> requiredOf(JsonNode schemas, String name) {
        List<String> out = new ArrayList<>();
        schemas.get(name).path("required").forEach(field -> out.add(field.asString()));
        return out;
    }

    private ResultActions add(long exerciseId, String fields) throws Exception {
        return addRaw("{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + exerciseId + "," + fields + "}");
    }

    private ResultActions addRaw(String body) throws Exception {
        return mvc.perform(post("/api/v1/workout-sessions/" + session + "/sets").header(HttpHeaders.AUTHORIZATION, me)
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions patchAs(String bearer, long sessionId, long setId, String body) throws Exception {
        return mvc.perform(patch("/api/v1/workout-sessions/" + sessionId + "/sets/" + setId)
                .header(HttpHeaders.AUTHORIZATION, bearer).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private JsonNode json(ResultActions result) throws Exception {
        return om.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private long openDay(String bearer) throws Exception {
        return json(mvc.perform(post("/api/v1/workout-sessions").header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"performedOn\":\"" + LocalDate.now(clock).minusDays(1) + "\"}"))
                .andExpect(status().is2xxSuccessful())).get("id").asLong();
    }

    private String signUp() {
        AuthResult result = authService.signUp("rir" + UUID.randomUUID().toString().substring(0, 8) + "@example.com",
                "hunter2hunter2", "민석");
        users.add(result.user().getId());
        return "Bearer " + result.tokens().accessToken();
    }

    private long idOf(String name) {
        return jdbc.queryForObject("select id from exercises where owner_id is null and name_ko = ?", Long.class, name);
    }
}
