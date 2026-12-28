package com.fitness.backend.routine.web;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitness.backend.auth.service.AuthService;
import com.jayway.jsonpath.JsonPath;
import jakarta.persistence.EntityManager;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.hamcrest.Matchers;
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
import org.springframework.transaction.annotation.Transactional;

/**
 * 오늘의 루틴 API.
 *
 * <p>부위·세트·후보를 고르는 규칙은 {@code routine.domain} 단위 테스트가 덮는다. 여기서 보는 것은
 * <b>배선</b>이다 — 분석 결과와 기록이 규칙에 제대로 들어가는지, 하루 하나·후보정·만족도의
 * 제약이 API에서 지켜지는지.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class RoutineApiTest {

    @Autowired MockMvc mvc;
    @Autowired AuthService authService;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;
    @Autowired Clock clock;

    private String bearer;
    private LocalDate today;
    private long benchPress;     // CHEST
    private long barbellCurl;    // BICEPS

    @BeforeEach
    void setUp() throws Exception {
        bearer = signUp();
        today = LocalDate.now(clock);
        benchPress = exerciseIdOf("바벨 벤치프레스");
        barbellCurl = exerciseIdOf("바벨 컬");
    }

    // ── 만들기

    @Test
    @DisplayName("기록이 없으면 주 5회로 보고 밀기 묶음을 6세트씩 — 첫날 18세트 네 종목, 규칙이 만들고 신뢰도 낮음 안내가 붙는다")
    void newUserGetsPushDay() throws Exception {
        createToday()
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.routineDate").value(today.toString()))
                .andExpect(jsonPath("$.referenceDate").value(today.minusDays(1).toString()))
                .andExpect(jsonPath("$.generatedBy").value("RULE"))
                // 왜 오늘 이 부위인지는 규칙이 쓴다 — 기록이 없으면 큰 근육 순서가 정했다고만 말한다
                .andExpect(jsonPath("$.reason").value("아직 분석할 기록이 없어서 큰 근육부터 시작해요. 오늘은 밀기 날이에요."))
                // 코어가 없는 날이라 코어를 말하지 않는다
                .andExpect(jsonPath("$.comment").value("큰 근육부터 시작해서 작은 근육으로 마무리하는 순서예요."))
                .andExpect(jsonPath("$.lowConfidence").value(true))
                .andExpect(jsonPath("$.totalSets").value(18))
                .andExpect(jsonPath("$.doneSets").value(0))
                // 처음 하는 종목뿐이어도 큰 근육(가슴)은 입문 대표 종목 둘로 나눈다. 어깨·삼두는 한 종목
                .andExpect(jsonPath("$.items", hasSize(4)))
                .andExpect(jsonPath("$.items[*].muscleGroup").value(
                        Matchers.contains("CHEST", "CHEST", "DELT_FRONT", "TRICEPS")))
                .andExpect(jsonPath("$.items[*].plannedSets").value(Matchers.contains(3, 3, 6, 6)))
                // 해 본 적 없는 종목이라 [처음]이 붙고, 중량 종목은 8~12회다
                .andExpect(jsonPath("$.items[0].firstTime").value(true))
                .andExpect(jsonPath("$.items[0].targetMin").value(8))
                .andExpect(jsonPath("$.items[0].targetMax").value(12))
                .andExpect(jsonPath("$.items[0].basisVerdict").value("INSUFFICIENT"))
                .andExpect(jsonPath("$.items[0].basisVerdictLabel").value("부족"))
                .andExpect(jsonPath("$.askFeedback").value(false));
    }

    @Test
    @DisplayName("하루에 하나 — 다시 누르면 같은 루틴을 200으로 준다")
    void oneRoutinePerDay() throws Exception {
        long first = idOf(createToday().andExpect(status().isCreated()));
        long again = idOf(createToday().andExpect(status().isOk()));

        assertEquals(first, again);
        mvc.perform(get("/api/v1/routines/today").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(first));
    }

    @Test
    @DisplayName("받기 전에는 오늘 루틴이 204다")
    void noRoutineYet() throws Exception {
        mvc.perform(get("/api/v1/routines/today").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("오늘 이미 한 부위는 빠진다 — 판정은 어제 기준이어도 회복은 오늘까지 본다")
    void excludesMuscleTrainedToday() throws Exception {
        sets(today, benchPress, 3);

        createToday()
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.items[?(@.muscleGroup == 'CHEST')]").isEmpty())
                .andExpect(jsonPath("$.items[0].muscleGroup").value("BACK"))
                // 오늘 세트는 기준일(어제) 밖이라 판정에 안 들어간다
                .andExpect(jsonPath("$.items[0].basisWeeklySets").value(0.0));
    }

    @Test
    @DisplayName("가슴만 3세트 했으면 밀기·상체가 많은 쪽이다 — 당기기도 상체라 어느 쪽으로도 많지 않은 하체가 온다")
    void lesserSideBundleComes() throws Exception {
        sets(today.minusDays(3), benchPress, 3);

        createToday()
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.items[*].muscleGroup").value(
                        Matchers.contains("QUADS", "QUADS", "POSTERIOR", "POSTERIOR", "CORE")))
                // 이유 문장도 같은 근거를 적는다 — 어느 쪽이 적은지와 묶음을 정한 부위의 수치
                .andExpect(jsonPath("$.reason").value(
                        "상체에 비해 하체가 적고 앞허벅지가 주 0세트로 부족해서 오늘은 하체 날이에요."));
    }

    /**
     * 균형 판정의 반올림이 그날 묶음을 바꾸지 않는지 본다(결정 기록 D-37). 두 사람은 당기기 한 세트만 다르다 — 회복이 끝난
     * 같은 날 운동했고, 등도 앞허벅지도 "부족"이라 균형이 아니면 더 모자란 앞허벅지가 먼저다. 전에는 11일째인 이날 18:9가
     * 11.5 ÷ 5.7 = 2.02배로 계산돼 당기기 날이 됐다.
     */
    @ParameterizedTest(name = "밀기 18 : 당기기 {0} → {1}")
    @CsvSource({
            "9, QUADS, 앞허벅지가 주 1.3세트로 부족해서 오늘은 하체 날이에요.",
            "8, BACK,  밀기에 비해 당기기가 적고 등이 주 1.3세트로 부족해서 오늘은 당기기 날이에요.",
    })
    @DisplayName("밀기가 정확히 2배면 당기기를 앞세우지 않고, 넘으면 앞세운다")
    void exactlyTwiceDoesNotPullTheBundle(int pull, String firstMuscle, String reason) throws Exception {
        LocalDate day = today.minusDays(11);
        sets(day, benchPress, 6);
        sets(day, exerciseIdOf("덤벨 숄더프레스"), 6);
        sets(day, exerciseIdOf("케이블 푸시다운"), 6);
        sets(day, exerciseIdOf("바벨 로우"), pull - 6);
        sets(day, exerciseIdOf("페이스풀"), 3);
        sets(day, barbellCurl, 3);
        sets(day, exerciseIdOf("바벨 스쿼트"), 2);
        sets(day, exerciseIdOf("루마니안 데드리프트"), 3);

        createToday()
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.items[0].muscleGroup").value(firstMuscle))
                .andExpect(jsonPath("$.reason").value(reason));
    }

    @Test
    @DisplayName("즐겨찾기한 종목이 후보 1순위가 된다")
    void favoriteComesFirst() throws Exception {
        // 입문 대표 종목(바벨 벤치프레스)보다 즐겨찾기가 먼저다
        long decline = exerciseIdOf("디클라인 덤벨 벤치프레스");
        mvc.perform(put("/api/v1/users/me/favorite-exercises/" + decline).header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().is2xxSuccessful());

        createToday()
                .andExpect(jsonPath("$.items[0].muscleGroup").value("CHEST"))
                .andExpect(jsonPath("$.items[0].exerciseId").value(decline))
                .andExpect(jsonPath("$.items[0].firstTime").value(true));
    }

    @Test
    @DisplayName("기록이 없으면 입문 대표 종목으로 짠다 — 벤치프레스 · 푸시업 · 덤벨 숄더프레스 · 케이블 푸시다운")
    void newUserGetsStarterExercises() throws Exception {
        createToday()
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.items[*].exerciseId").value(Matchers.contains(
                        (int) benchPress,
                        (int) exerciseIdOf("푸시업"),
                        (int) exerciseIdOf("덤벨 숄더프레스"),
                        (int) exerciseIdOf("케이블 푸시다운"))));
    }

    @Test
    @DisplayName("오늘 전에 해 본 종목으로 바꾸면 [처음]이 떨어진다")
    void swapToDoneExerciseIsNotFirstTime() throws Exception {
        long routineId = idOf(createToday());
        long itemId = itemId(routineId, 0);
        String alternatives = mvc.perform(get("/api/v1/routines/" + routineId + "/items/" + itemId + "/alternatives")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        long done = ((Number) JsonPath.read(alternatives, "$[0].exerciseId")).longValue();
        sets(today.minusDays(3), done, 3);   // 지난 날짜로 나중에 적은 기록

        updateItem(routineId, itemId, "{\"exerciseId\":" + done + "}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].exerciseId").value(done))
                .andExpect(jsonPath("$.items[0].firstTime").value(false));
    }

    @Test
    @DisplayName("루틴을 받으면 그날 기록에 루틴이 이어진다")
    void linksDayRecord() throws Exception {
        long routineId = idOf(createToday());

        mvc.perform(post("/api/v1/workout-sessions")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"performedOn\":\"" + today + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.routineId").value(routineId));
    }

    @Test
    @DisplayName("체크한 본세트가 진행으로 잡히고, 계획보다 많이 해도 계획만큼만 센다")
    void doneSetsCappedByPlan() throws Exception {
        long routineId = idOf(createToday());
        long chestExercise = itemExerciseId(routineId, 0);

        sets(today, chestExercise, 8);

        routine(routineId)
                .andExpect(jsonPath("$.items[0].doneSets").value(8))
                // 첫 항목(가슴의 첫 종목)의 계획은 3세트다
                .andExpect(jsonPath("$.doneSets").value(3))
                .andExpect(jsonPath("$.askFeedback").value(true));
    }

    // ── 후보정

    @Test
    @DisplayName("같은 부위 종목으로 바꾸고 세트를 조정한다 — 바꾼 표시가 남는다")
    void swapAndAdjust() throws Exception {
        long routineId = idOf(createToday());
        long itemId = itemId(routineId, 0);
        long before = itemExerciseId(routineId, 0);

        String alternatives = mvc.perform(get("/api/v1/routines/" + routineId + "/items/" + itemId + "/alternatives")
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].exerciseId", not(Matchers.hasItem((int) before))))
                // 기구가 다른 종목이 먼저 온다
                .andExpect(jsonPath("$[0].sameEquipment").value(false))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        long after = ((Number) JsonPath.read(alternatives, "$[0].exerciseId")).longValue();
        assertNotEquals(before, after);

        updateItem(routineId, itemId, "{\"exerciseId\":" + after + ",\"plannedSets\":2}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].exerciseId").value(after))
                .andExpect(jsonPath("$.items[0].plannedSets").value(2))
                .andExpect(jsonPath("$.items[0].adjusted").value(true))
                .andExpect(jsonPath("$.items[1].adjusted").value(false))
                .andExpect(jsonPath("$.totalSets").value(17));
    }

    @Test
    @DisplayName("빼지 않은 다른 항목에 있는 종목으로는 바꿀 수 없다 — 같은 종목이 두 항목이면 진행이 두 번 세어진다")
    void swapToExerciseAlreadyInRoutineRejected() throws Exception {
        long routineId = idOf(createToday());
        long first = itemExerciseId(routineId, 0);
        long secondItem = itemId(routineId, 1);

        updateItem(routineId, secondItem, "{\"exerciseId\":" + first + "}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));

        // 그 항목을 빼면 그 종목으로 바꿀 수 있고, 지금 종목을 다시 보내는 것은 그대로 받는다
        mvc.perform(delete("/api/v1/routines/" + routineId + "/items/" + itemId(routineId, 0))
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk());
        updateItem(routineId, secondItem, "{\"exerciseId\":" + first + "}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[1].exerciseId").value(first));
        updateItem(routineId, secondItem, "{\"exerciseId\":" + first + "}").andExpect(status().isOk());
    }

    @Test
    @DisplayName("교체·빼기를 하면 종목 설명을 남은 항목으로 다시 고른다 — 세트만 바꾸면 그대로, 저장된 설명은 안 바뀐다")
    void commentFollowsRemainingItems() throws Exception {
        String original = "큰 근육부터 시작해서 작은 근육으로 마무리하는 순서예요.";
        long routineId = idOf(createToday().andExpect(jsonPath("$.comment").value(original)));

        updateItem(routineId, itemId(routineId, 2), "{\"plannedSets\":4}")
                .andExpect(jsonPath("$.comment").value(original));

        // 어깨·삼두를 빼면 가슴만 남는다 — "작은 근육으로 마무리"가 아니다
        for (int index : new int[] {2, 3}) {
            mvc.perform(delete("/api/v1/routines/" + routineId + "/items/" + itemId(routineId, index))
                            .header(HttpHeaders.AUTHORIZATION, bearer))
                    .andExpect(status().isOk());
        }
        routine(routineId).andExpect(jsonPath("$.comment").value("큰 근육 위주로, 큰 부위부터 하는 순서예요."));

        assertEquals(original, jdbc.queryForObject("SELECT comment FROM routines WHERE id = ?", String.class, routineId));
    }

    @Test
    @DisplayName("모든 묶음이 회복 중이면 빈 루틴과 그 이유 문장")
    void emptyRoutineWhenAllRecovering() throws Exception {
        String email = "r" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        AuthService.AuthResult user = authService.signUp(email, "hunter2hunter2", "민석");
        bearer = "Bearer " + user.tokens().accessToken();
        long userId = user.user().getId();
        // 어제 하체·밀기·당기기·코어를 다 했다 — 오늘은 모두 회복 중
        for (String name : List.of("바벨 벤치프레스", "랫풀다운: 와이드 그립", "바벨 스쿼트", "케이블 크런치")) {
            sets(today.minusDays(1), exerciseIdOf(name), 3);
        }
        createToday()
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.reason").value("하체, 밀기, 당기기와 코어가 모두 회복 중이라 오늘은 담을 부위가 없어요."));

    }

    @Test
    @DisplayName("다른 부위 종목으로는 바꿀 수 없다 — 루틴의 근거가 무너진다")
    void swapToOtherMuscleRejected() throws Exception {
        long routineId = idOf(createToday());

        updateItem(routineId, itemId(routineId, 0), "{\"exerciseId\":" + barbellCurl + "}")
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("세트는 1~10만 받는다")
    void plannedSetsBounded() throws Exception {
        long routineId = idOf(createToday());

        updateItem(routineId, itemId(routineId, 0), "{\"plannedSets\":0}").andExpect(status().isBadRequest());
        updateItem(routineId, itemId(routineId, 0), "{\"plannedSets\":11}").andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("빼기는 지우지 않고 표시만 한다 — 합계에서는 빠진다")
    void removeKeepsItem() throws Exception {
        long routineId = idOf(createToday());

        mvc.perform(delete("/api/v1/routines/" + routineId + "/items/" + itemId(routineId, 0))
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(4)))
                .andExpect(jsonPath("$.items[0].removed").value(true))
                .andExpect(jsonPath("$.items[0].adjusted").value(true))
                .andExpect(jsonPath("$.totalSets").value(15));
    }

    // ── 보던 값과 다르면 고치지 않는다(결정 기록 D-43)

    /** 종목은 A(지금)·B(바꾸려는 것)·C(그 밖). 지금은 A·3세트다 */
    @ParameterizedTest(name = "{0} 보던 값 {1} → {2}")
    @CsvSource(delimiter = '|', textBlock = """
            plannedSets:5                | A / 3     | 200
            plannedSets:5                | C,A / 6,3 | 200
            plannedSets:5                | A / 6     | 409
            plannedSets:5                | C / 3     | 409
            plannedSets:3                | A / 6     | 200
            plannedSets:3                | C / 6     | 409
            plannedSets:3                | C / 3     | 409
            exerciseId:B                 | A         | 200
            exerciseId:B                 | C,A       | 200
            exerciseId:B                 | C         | 409
            exerciseId:A                 | C         | 200
            exerciseId:B                 | A / 6     | 409
            exerciseId:B,plannedSets:5   | A / 3     | 200
            exerciseId:B,plannedSets:5   | A / 6     | 409
            exerciseId:B,plannedSets:5   | C / 3     | 409
            """)
    void onlyWhenAsExpected(String change, String expected, int status) throws Exception {
        long routineId = idOf(createToday());
        long itemId = itemId(routineId, 0);
        long a = itemExerciseId(routineId, 0);
        long b = alternative(routineId, itemId, 0);
        String[] seen = expected.split(" / ");
        String body = ("{" + change + ",expectedExerciseIds:[" + seen[0] + "]"
                + (seen.length > 1 ? ",expectedPlannedSets:[" + seen[1] + "]" : "") + "}")
                .replaceAll("([a-zA-Z]{2,}):", "\"$1\":")
                .replaceAll("\\bA\\b", "" + a).replaceAll("\\bB\\b", "" + b)
                .replaceAll("\\bC\\b", "" + alternative(routineId, itemId, 1));

        ResultActions answer = updateItem(routineId, itemId, body).andExpect(status().is(status));

        boolean saved = status == 200;
        if (!saved) {
            answer.andExpect(jsonPath("$.code").value("ROUTINE_ITEM_CHANGED"));
        }
        routine(routineId)
                .andExpect(jsonPath("$.items[0].exerciseId").value(saved && change.contains(":B") ? b : a))
                .andExpect(jsonPath("$.items[0].plannedSets").value(saved && change.contains("Sets:5") ? 5 : 3));
    }

    @Test
    @DisplayName("확인한 종목일 때만 뺀다. 세트 수만 바뀐 것은 뺀다. 이미 뺀 것은 다시 와도 받고, 뺀 뒤에 온 수정은 거절한다")
    void removesOnlyExpectedExercise() throws Exception {
        long routineId = idOf(createToday());
        long itemId = itemId(routineId, 0);
        long exerciseId = itemExerciseId(routineId, 0);
        long other = alternative(routineId, itemId, 0);

        remove(routineId, itemId, "" + other)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ROUTINE_ITEM_CHANGED"))
                .andExpect(jsonPath("$.message").value("그사이 종목이 바뀌어 루틴에서 빼지 않았어요."));
        routine(routineId).andExpect(jsonPath("$.items[0].removed").value(false));

        updateItem(routineId, itemId, "{\"plannedSets\":4}").andExpect(status().isOk());
        remove(routineId, itemId, "" + exerciseId)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].removed").value(true));
        for (long expected : List.of(exerciseId, other)) {
            remove(routineId, itemId, "" + expected).andExpect(status().isOk());
        }

        for (String change : List.of("\"plannedSets\":5,\"expectedPlannedSets\":[4]", "\"exerciseId\":" + other)) {
            updateItem(routineId, itemId, "{" + change + ",\"expectedExerciseIds\":[" + exerciseId + "]}")
                    .andExpect(status().isConflict());
        }
        routine(routineId)
                .andExpect(jsonPath("$.items[0].removed").value(true))
                .andExpect(jsonPath("$.items[0].plannedSets").value(4))
                .andExpect(jsonPath("$.items[0].exerciseId").value(exerciseId));
    }

    /** 일부만 보낸 것을 예전 화면의 요청으로 받으면, 확인하지 않은 채 덮어쓴다 */
    @ParameterizedTest
    @ValueSource(strings = {
            "\"plannedSets\":5,\"expectedExerciseIds\":[A]",
            "\"plannedSets\":5,\"expectedPlannedSets\":[3]",
            "\"exerciseId\":A,\"expectedPlannedSets\":[3]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[],\"expectedPlannedSets\":[3]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[A],\"expectedPlannedSets\":[]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[A,null],\"expectedPlannedSets\":[3]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[A,0],\"expectedPlannedSets\":[3]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[A],\"expectedPlannedSets\":[3,0]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[A],\"expectedPlannedSets\":[3,11]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[A],\"expectedPlannedSets\":[3,null]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[A,A,A,A,A,A,A,A,A,A,A],\"expectedPlannedSets\":[3]",
            "\"plannedSets\":5,\"expectedExerciseIds\":[\"가\"],\"expectedPlannedSets\":[3]",
            "\"plannedSets\":5,\"expectedExerciseIds\":{\"a\":1},\"expectedPlannedSets\":[3]",
    })
    void badExpectationsRejected(String fields) throws Exception {
        long routineId = idOf(createToday());
        long itemId = itemId(routineId, 0);
        String body = "{" + fields.replaceAll("\\bA\\b", "" + itemExerciseId(routineId, 0)) + "}";

        updateItem(routineId, itemId, body)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        routine(routineId).andExpect(jsonPath("$.items[0].plannedSets").value(3));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "0", "-1", "undefined", "1.5"})
    void badExpectedExerciseNeverRemoves(String expected) throws Exception {
        long routineId = idOf(createToday());

        remove(routineId, itemId(routineId, 0), expected)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        routine(routineId).andExpect(jsonPath("$.items[0].removed").value(false));
    }

    @Test
    @DisplayName("같은 값이 두 번 들어 있거나 그런 종목이 없어도 나머지로 본다")
    void harmlessExpectations() throws Exception {
        long routineId = idOf(createToday());
        long exerciseId = itemExerciseId(routineId, 0);

        updateItem(routineId, itemId(routineId, 0), "{\"plannedSets\":5,\"expectedExerciseIds\":[999999999,"
                + exerciseId + "," + exerciseId + "],\"expectedPlannedSets\":[3,3]}").andExpect(status().isOk());
    }

    @Test
    @DisplayName("보던 값이 맞아도 원래 규칙은 그대로다 — 다른 부위, 이미 있는 종목, 지난 루틴, 남의 루틴. 지난·남의 루틴은 값을 견주기 전에 막는다")
    void expectationsDoNotReplaceRules() throws Exception {
        long routineId = idOf(createToday());
        long itemId = itemId(routineId, 0);
        long exerciseId = itemExerciseId(routineId, 0);
        for (long refused : new long[] {barbellCurl, itemExerciseId(routineId, 1)}) {
            updateItem(routineId, itemId, "{\"exerciseId\":" + refused + ",\"expectedExerciseIds\":[" + exerciseId + "]}")
                    .andExpect(status().isBadRequest());
        }

        String mine = bearer;
        bearer = signUp();
        String wrong = "{\"plannedSets\":5,\"expectedExerciseIds\":[999],\"expectedPlannedSets\":[1]}";
        updateItem(routineId, itemId, wrong).andExpect(status().isNotFound());
        remove(routineId, itemId, "" + exerciseId).andExpect(status().isNotFound());

        bearer = mine;
        moveToYesterday(routineId);
        updateItem(routineId, itemId, wrong).andExpect(status().isBadRequest());
        remove(routineId, itemId, "999").andExpect(status().isBadRequest());
        remove(routineId, itemId, "" + exerciseId).andExpect(status().isBadRequest());
        routine(routineId)
                .andExpect(jsonPath("$.items[0].removed").value(false))
                .andExpect(jsonPath("$.items[0].plannedSets").value(3));
    }

    @Test
    @DisplayName("지난 루틴은 고칠 수 없다")
    void pastRoutineIsFrozen() throws Exception {
        long routineId = idOf(createToday());
        long itemId = itemId(routineId, 0);
        moveToYesterday(routineId);

        updateItem(routineId, itemId, "{\"plannedSets\":3}").andExpect(status().isBadRequest());
        mvc.perform(delete("/api/v1/routines/" + routineId + "/items/" + itemId)
                        .header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("남의 루틴은 있는지조차 알 수 없다 — 404")
    void othersRoutineIsNotFound() throws Exception {
        long routineId = idOf(createToday());
        String other = signUp();

        mvc.perform(get("/api/v1/routines/" + routineId).header(HttpHeaders.AUTHORIZATION, other))
                .andExpect(status().isNotFound());
        mvc.perform(put("/api/v1/routines/" + routineId + "/feedback")
                        .header(HttpHeaders.AUTHORIZATION, other)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rating\":\"GOOD\"}"))
                .andExpect(status().isNotFound());
    }

    // ── 만족도

    @Test
    @DisplayName("만족도는 루틴당 한 번 — 좋았어요는 이유를 남기지 않고, 두 번째는 409")
    void feedbackOnce() throws Exception {
        long routineId = idOf(createToday());

        feedback(routineId, "{\"rating\":\"GOOD\",\"reason\":\"TOO_MUCH\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.feedback.rating").value("GOOD"))
                .andExpect(jsonPath("$.feedback.reason").isEmpty())
                .andExpect(jsonPath("$.feedback.skipped").value(false));

        feedback(routineId, "{\"rating\":\"BAD\"}").andExpect(status().isConflict());
    }

    @Test
    @DisplayName("별로였어요는 이유를 남기고, 건너뛰어도 다시 묻지 않는다")
    void feedbackReasonAndSkip() throws Exception {
        long routineId = idOf(createToday());
        feedback(routineId, "{\"rating\":\"BAD\",\"reason\":\"TOO_MUCH\"}")
                .andExpect(jsonPath("$.feedback.reason").value("TOO_MUCH"));

        String other = signUp();
        bearer = other;
        long skipped = idOf(createToday());
        feedback(skipped, "{\"skipped\":true}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.feedback.skipped").value(true));
        feedback(skipped, "{\"skipped\":true}").andExpect(status().isConflict());
    }

    @Test
    @DisplayName("만족도도 건너뛰기도 없으면 400")
    void feedbackNeedsSomething() throws Exception {
        long routineId = idOf(createToday());

        feedback(routineId, "{}").andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("지난 루틴은 그 부위를 체크한 날에만 다음 방문에 묻고, 답하면 더 묻지 않는다")
    void feedbackPendingForPastRoutine() throws Exception {
        long routineId = idOf(createToday());
        long chestExercise = itemExerciseId(routineId, 0);
        moveToYesterday(routineId);

        // 체크하지 않은 날은 묻지 않는다
        pending().andExpect(status().isNoContent());

        sets(today.minusDays(1), chestExercise, 2);
        pending()
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(routineId))
                // 홈 카드의 인라인 질문은 오늘 루틴만이다
                .andExpect(jsonPath("$.askFeedback").value(false));

        feedback(routineId, "{\"skipped\":true}").andExpect(status().isOk());
        pending().andExpect(status().isNoContent());
    }

    // ── 도우미

    private String signUp() {
        String email = "r" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        return "Bearer " + authService.signUp(email, "hunter2hunter2", "민석").tokens().accessToken();
    }

    private ResultActions createToday() throws Exception {
        return mvc.perform(post("/api/v1/routines/today").header(HttpHeaders.AUTHORIZATION, bearer));
    }

    private ResultActions routine(long routineId) throws Exception {
        return mvc.perform(get("/api/v1/routines/" + routineId).header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk());
    }

    private ResultActions pending() throws Exception {
        return mvc.perform(get("/api/v1/routines/feedback-pending").header(HttpHeaders.AUTHORIZATION, bearer));
    }

    private ResultActions updateItem(long routineId, long itemId, String body) throws Exception {
        return mvc.perform(patch("/api/v1/routines/" + routineId + "/items/" + itemId)
                .header(HttpHeaders.AUTHORIZATION, bearer)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    private ResultActions remove(long routineId, long itemId, String expectedExerciseId) throws Exception {
        return mvc.perform(delete("/api/v1/routines/" + routineId + "/items/" + itemId)
                .queryParam("expectedExerciseId", expectedExerciseId)
                .header(HttpHeaders.AUTHORIZATION, bearer));
    }

    private long alternative(long routineId, long itemId, int index) throws Exception {
        return readLong(mvc.perform(get("/api/v1/routines/" + routineId + "/items/" + itemId + "/alternatives")
                .header(HttpHeaders.AUTHORIZATION, bearer)), "$[" + index + "].exerciseId");
    }

    private ResultActions feedback(long routineId, String body) throws Exception {
        return mvc.perform(put("/api/v1/routines/" + routineId + "/feedback")
                .header(HttpHeaders.AUTHORIZATION, bearer)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    /** 오늘 만든 루틴을 어제 것으로 옮긴다. 하루를 실제로 기다릴 수 없어서다 */
    private void moveToYesterday(long routineId) {
        em.flush();
        jdbc.update("UPDATE routines SET routine_date = ?, reference_date = ? WHERE id = ?",
                today.minusDays(1), today.minusDays(2), routineId);
        em.clear();
    }

    private long itemId(long routineId, int index) throws Exception {
        return readLong(routine(routineId), "$.items[" + index + "].id");
    }

    private long itemExerciseId(long routineId, int index) throws Exception {
        return readLong(routine(routineId), "$.items[" + index + "].exerciseId");
    }

    private static long idOf(ResultActions result) throws Exception {
        return readLong(result, "$.id");
    }

    private static long readLong(ResultActions result, String path) throws Exception {
        String body = result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return ((Number) JsonPath.read(body, path)).longValue();
    }

    private void sets(LocalDate day, long exerciseId, int count) throws Exception {
        String body = mvc.perform(post("/api/v1/workout-sessions")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"performedOn\":\"" + day + "\"}"))
                .andExpect(status().is2xxSuccessful())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        long session = ((Number) JsonPath.read(body, "$.id")).longValue();
        for (int i = 0; i < count; i++) {
            mvc.perform(post("/api/v1/workout-sessions/" + session + "/sets")
                            .header(HttpHeaders.AUTHORIZATION, bearer)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"clientSetId\":\"" + UUID.randomUUID() + "\",\"exerciseId\":" + exerciseId
                                    + ",\"weightKg\":40.0,\"reps\":10}"))
                    .andExpect(status().isCreated());
        }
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
