package com.fitness.backend.analysis;

import static org.assertj.core.api.Assertions.assertThat;

import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.domain.RecoveryEvaluation;
import com.fitness.backend.analysis.service.RecoveryService;
import com.fitness.backend.analysis.web.AnalysisDtos.RecoveryMuscleResponse;
import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.importing.domain.SetKind;
import com.fitness.backend.importing.service.ImportService;
import com.fitness.backend.importing.web.ImportDtos.ImportDay;
import com.fitness.backend.importing.web.ImportDtos.ImportExercise;
import com.fitness.backend.importing.web.ImportDtos.ImportRequest;
import com.fitness.backend.importing.web.ImportDtos.ImportSet;
import com.fitness.backend.routine.service.RoutineService;
import com.fitness.backend.workout.service.WorkoutService;
import com.fitness.backend.workout.web.WorkoutDtos.CreateSetRequest;
import com.fitness.backend.workout.web.WorkoutDtos.OpenDayRequest;
import com.fitness.backend.workout.web.WorkoutDtos.UpdateSessionRequest;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 가져온 세트의 운동 시각(결정 기록 D-32) — 가져오기부터 회복 지도·오늘의 루틴까지 이어서 본다.
 *
 * <p>가져온 때와 보는 때가 결과를 정하므로 시계를 옮겨 가며 확인한다. 만든 계정은 끝나고 지운다.
 */
@SpringBootTest
class ImportedTrainingTimeTest {

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    /** 운동한 날 — 2026-12-15 */
    private static final LocalDate D = LocalDate.of(2026, 12, 15);
    private static final String CHEST = "바벨 벤치프레스";
    private static final String BACK = "친업";
    private static final String QUADS = "바벨 스쿼트";

    private static volatile Instant now = Instant.now();

    @TestConfiguration
    static class MovableClock {
        @Bean
        @Primary
        Clock movableClock() {
            return new Clock() {
                @Override
                public ZoneId getZone() {
                    return SEOUL;
                }

                @Override
                public Clock withZone(ZoneId zone) {
                    return Clock.fixed(now, zone);
                }

                @Override
                public Instant instant() {
                    return now;
                }
            };
        }
    }

    @Autowired AuthService authService;
    @Autowired ImportService importService;
    @Autowired WorkoutService workoutService;
    @Autowired RecoveryService recoveryService;
    @Autowired RoutineService routineService;
    @Autowired JdbcTemplate jdbc;

    private final List<Long> users = new ArrayList<>();
    private long user;

    @BeforeEach
    void setUp() {
        user = newUser();
    }

    @AfterEach
    void cleanUp() {
        for (Long id : users) {
            jdbc.update("delete from routines where user_id = ?", id);
            jdbc.update("delete from workout_sessions where user_id = ?", id);
            jdbc.update("delete from users where id = ?", id);
        }
        now = Instant.now();
    }

    // ---- 가져온 날과 운동한 날 ----

    @Test
    @DisplayName("지난 날짜의 일지는 그날 18시 — 같은 시각에 직접 기록한 사람과 지도도 루틴도 같다")
    void pastJournalMatchesDirectRecordAtSix() {
        at(1, "10:00:00");
        bring(0, "1", sets(CHEST, 3));
        assertThat(savedTimes()).containsExactly("15 12:00:00", "15 12:00:01", "15 12:00:02");

        at(1, "22:00:00");
        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 18:00:00");
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(42);
        assertThat(excluded(MuscleGroup.CHEST)).isTrue();
        List<String> imported = routine();

        user = newUser();
        at(0, "18:00:00");
        record(0, 1, CHEST, 3);
        at(1, "22:00:00");
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(42);
        assertThat(routine()).isEqualTo(imported).doesNotContain("가슴");
    }

    @Test
    @DisplayName("오늘 오전에 가져오면 가져온 시각 — 저녁까지 100%로 멈춰 있지 않는다")
    void todayMorningUsesImportMoment() {
        at(0, "09:00:00");
        bring(0, "1", sets(CHEST, 3), sets(BACK, 2));
        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 09:00:00");

        at(0, "19:00:00");
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(79);
        assertThat(fatigue(MuscleGroup.BACK)).isEqualTo(79);
        at(1, "19:00:00");
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(29);
        assertThat(excluded(MuscleGroup.CHEST)).isFalse();
    }

    @ParameterizedTest(name = "{0}에 보면 {1}%")
    @DisplayName("오늘 낮에 가져오면 18시 — 18시 전에는 100%에 머물고 그 뒤로 준다. 운동 시각과 회복 시각은 언제 봐도 같다")
    @CsvSource({
            "13:00:00, 100",
            "13:15:00, 100",
            "16:00:00, 100",
            "17:59:59, 100",
            "18:00:00, 100",
            "18:00:01, 100",
            "19:00:00, 98",
            "20:00:00, 96"})
    void todayAfternoonAroundSix(String look, int pct) {
        at(0, "13:00:00");
        bring(0, "1", sets(CHEST, 3));

        at(0, look);
        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 18:00:00");
        assertThat(recoveredAt(MuscleGroup.CHEST)).isEqualTo("17 18:00:00");
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(pct);
        assertThat(muscle(MuscleGroup.CHEST).recentSets()).isEqualTo(3);
        assertThat(excluded(MuscleGroup.CHEST)).isTrue();
        assertThat(routine()).isNotEmpty().doesNotContain("가슴");
    }

    @ParameterizedTest(name = "{0}")
    @DisplayName("먼저 받은 응답으로 나중 피로를 계산해도 그때 새로 물은 것과 같다 — 열어 둔 화면과 다시 연 화면")
    @CsvSource({
            "오늘 낮에 가져옴", "오늘 오전에 가져옴", "정오에 걸쳐 가져옴", "직접 체크", "어제 기록을 오늘로 옮김",
            "낮에 가져온 뒤 직접 체크"})
    void openScreenMatchesFreshLoad(String how) {
        switch (how) {
            case "오늘 낮에 가져옴" -> {
                at(0, "13:00:00");
                bring(0, "1", sets(CHEST, 3));
            }
            case "오늘 오전에 가져옴" -> {
                at(0, "09:00:00");
                bring(0, "1", sets(CHEST, 3));
            }
            case "정오에 걸쳐 가져옴" -> {
                at(0, "12:00:02");
                bring(0, "1", sets(CHEST, 5));
            }
            case "직접 체크" -> {
                at(0, "12:30:00");
                record(0, 1, CHEST, 3);
            }
            case "어제 기록을 오늘로 옮김" -> {
                at(-1, "20:00:00");
                record(-1, 1, CHEST, 3);
                at(0, "12:30:00");
                move(jdbc.queryForObject("select id from workout_sessions where user_id = ?", Long.class, user), 0);
            }
            case "낮에 가져온 뒤 직접 체크" -> {
                at(0, "12:30:00");
                bring(0, "1", sets(CHEST, 3));
                at(0, "12:50:00");
                record(0, 1, CHEST, 1);
            }
            default -> throw new IllegalArgumentException(how);
        }

        String[][] looks = {{"0", "13:00:00"}, {"0", "13:15:00"}, {"0", "16:00:00"}, {"0", "17:59:59"}, {"0", "18:00:00"},
                {"0", "19:00:00"}, {"1", "10:00:00"}, {"1", "21:00:00"}, {"2", "03:50:25"}, {"2", "08:00:00"}};
        List<RecoveryMuscleResponse> seen = new ArrayList<>();
        for (String[] look : looks) {
            at(Integer.parseInt(look[0]), look[1]);
            RecoveryMuscleResponse fresh = muscle(MuscleGroup.CHEST);
            seen.add(fresh);
            for (RecoveryMuscleResponse open : seen) {
                assertThat(open.trainedAt()).as("D+%s %s", look[0], look[1]).isEqualTo(fresh.trainedAt());
                assertThat(open.recoveredAt()).isEqualTo(fresh.recoveredAt());
                assertThat(RecoveryEvaluation.fatiguePct(open.trainedAt(), OffsetDateTime.ofInstant(now, SEOUL), 48))
                        .as("D+%s %s", look[0], look[1]).isEqualTo(fresh.fatiguePct());
            }
        }
    }

    @Test
    @DisplayName("오늘 18시가 지나 가져와도 18시")
    void todayEvening() {
        at(0, "21:00:00");
        bring(0, "1", sets(CHEST, 3));
        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 18:00:00");
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(94);
    }

    @ParameterizedTest(name = "다음 날 {0}")
    @DisplayName("자정이 지나 어제 일지를 가져오면 어제 18시 — 새벽 6시 앞뒤가 같다. 직접 체크한 세트만 6시로 갈린다")
    @CsvSource({
            "00:00:02, 16 00:00:02",
            "05:59:59, 16 05:59:59",
            "06:00:00, 15 18:00:00"})
    void yesterdayAroundMidnightAndSix(String moment, String direct) {
        at(1, moment);
        bring(0, "1", sets(CHEST, 3));
        record(0, 2, QUADS, 1);

        at(1, "12:00:00");
        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 18:00:00");
        assertThat(trainedAt(MuscleGroup.QUADS)).isEqualTo(direct);
    }

    @Test
    @DisplayName("날짜를 옮긴 기록은 옮긴 날의 18시 — 저장 시각의 날짜와 운동한 날이 다르다")
    void movedDay() {
        at(0, "09:00:00");
        long session = bring(0, "1", sets(CHEST, 3));
        move(session, -1);
        assertThat(trainedAt(MuscleGroup.CHEST)).as("어제로 옮김").isEqualTo("14 18:00:00");

        user = newUser();
        at(0, "02:00:00");
        session = bring(0, "1", sets(CHEST, 3));
        move(session, -1);
        assertThat(trainedAt(MuscleGroup.CHEST)).as("새벽에 가져와도 어제 밤에 이어 한 것으로 보지 않는다")
                .isEqualTo("14 18:00:00");

        user = newUser();
        at(1, "10:00:00");
        session = bring(-1, "1", sets(CHEST, 3));
        move(session, 0);
        assertThat(trainedAt(MuscleGroup.CHEST)).as("다음 날로 옮김").isEqualTo("15 18:00:00");
    }

    // ---- 한 번에 가져온 회차는 한 시각 ----

    @ParameterizedTest(name = "{0}에 가져오면 {1}~{2}에 저장되고 {3}에 한 것")
    @DisplayName("정오·자정에 걸쳐 저장돼도 한 회차의 모든 부위가 같은 시각·같은 피로도다")
    @CsvSource({
            "11:59:59, 15 11:59:53, 15 11:59:58, 15 11:59:59",
            "12:00:00, 15 11:59:54, 15 11:59:59, 15 12:00:00",
            "12:00:01, 15 11:59:55, 15 12:00:00, 15 12:00:01",
            "12:00:02, 15 11:59:56, 15 12:00:01, 15 12:00:02",
            "12:00:05, 15 11:59:59, 15 12:00:04, 15 12:00:05",
            "12:00:06, 15 12:00:00, 15 12:00:05, 15 18:00:00",
            "00:00:00, 14 23:59:54, 14 23:59:59, 15 00:00:00",
            "00:00:02, 14 23:59:56, 15 00:00:01, 15 00:00:02",
            "00:00:06, 15 00:00:00, 15 00:00:05, 15 00:00:06"})
    void oneBatchOneMoment(String moment, String first, String last, String trained) {
        at(0, moment);
        bring(0, "1", sets(CHEST, 2), sets(BACK, 2), sets(QUADS, 2));
        assertThat(savedTimes()).hasSize(6).startsWith(first).endsWith(last);

        for (String[] look : new String[][] {{"0", "20:00:00"}, {"1", "10:00:00"}, {"1", "22:00:00"}}) {
            at(Integer.parseInt(look[0]), look[1]);
            for (MuscleGroup group : List.of(MuscleGroup.CHEST, MuscleGroup.BACK, MuscleGroup.QUADS)) {
                assertThat(trainedAt(group)).as("D+%s %s %s", look[0], look[1], group).isEqualTo(trained);
                assertThat(fatigue(group)).isEqualTo(fatigue(MuscleGroup.CHEST));
                assertThat(excluded(group)).isEqualTo(excluded(MuscleGroup.CHEST));
            }
        }
    }

    @Test
    @DisplayName("정오에 걸친 회차 바로 뒤에 저장된 저녁 일지는 끌려가지 않는다 — 회차마다 따로 본다")
    void eveningJournalAfterNoonBatch() {
        at(0, "12:00:02");
        bring(0, "1", sets(CHEST, 3), sets(BACK, 2));
        at(0, "21:00:00");
        bring(0, "2", sets(QUADS, 3));
        assertThat(savedTimes()).as("앞 회차에 1초 간격으로 이어진다")
                .containsSequence("15 12:00:01", "15 12:00:02", "15 12:00:03");

        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 12:00:02");
        assertThat(trainedAt(MuscleGroup.BACK)).isEqualTo("15 12:00:02");
        assertThat(trainedAt(MuscleGroup.QUADS)).isEqualTo("15 18:00:00");
    }

    @Test
    @DisplayName("같은 날 일지 여럿 — 오전에 가져온 회차는 그 시각, 저녁에 가져온 회차는 18시. 같은 부위면 늦은 쪽")
    void severalRounds() {
        at(0, "09:00:00");
        bring(0, "1", sets(CHEST, 3), sets(BACK, 2));
        at(0, "21:00:00");
        bring(0, "2", sets(QUADS, 3), sets(BACK, 1));

        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 09:00:00");
        assertThat(trainedAt(MuscleGroup.QUADS)).isEqualTo("15 18:00:00");
        assertThat(trainedAt(MuscleGroup.BACK)).isEqualTo("15 18:00:00");
        assertThat(muscle(MuscleGroup.BACK).recentSets()).isEqualTo(3);
    }

    @Test
    @DisplayName("오전에 가져온 일지를 저녁에 다시 가져와 늘어난 세트는 18시, 있던 세트는 그대로")
    void appendedLater() {
        at(0, "09:00:00");
        bring(0, "1", sets(CHEST, 3));
        at(0, "21:00:00");
        bring(0, "1", sets(CHEST, 3), sets(BACK, 2));
        assertThat(jdbc.queryForObject("select count(distinct round_no) from workout_sets w "
                + "join workout_sessions s on s.id = w.session_id where s.user_id = ?", Integer.class, user)).isOne();

        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 09:00:00");
        assertThat(trainedAt(MuscleGroup.BACK)).isEqualTo("15 18:00:00");
    }

    // ---- 직접 기록과 섞일 때 ----

    @Test
    @DisplayName("가져온 회차에 직접 체크한 세트는 체크한 시각 그대로 — 서로 끌고 가지 않는다")
    void mixedRound() {
        at(0, "12:00:02");
        bring(0, "1", sets(BACK, 3), sets(QUADS, 2));
        at(0, "12:00:30");
        record(0, 1, CHEST, 1);
        at(0, "20:00:00");
        record(0, 1, QUADS, 1);

        at(1, "10:00:00");
        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 12:00:30");
        assertThat(trainedAt(MuscleGroup.QUADS)).as("같은 부위면 늦은 쪽").isEqualTo("15 20:00:00");
        assertThat(trainedAt(MuscleGroup.BACK)).isEqualTo("15 12:00:02");
    }

    @Test
    @DisplayName("직접 기록 뒤에 이어 붙은 가져온 세트 — 직접은 체크한 시각, 가져온 것은 18시")
    void chainedAfterDirect() {
        at(1, "01:00:00");
        record(0, 1, CHEST, 3);
        at(1, "10:00:00");
        bring(0, "1", sets(BACK, 3));
        assertThat(savedTimes()).endsWith("16 01:00:01", "16 01:00:02", "16 01:00:03");

        at(2, "04:00:00");
        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("16 01:00:00");
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(44);
        assertThat(trainedAt(MuscleGroup.BACK)).isEqualTo("15 18:00:00");
        assertThat(fatigue(MuscleGroup.BACK)).isEqualTo(29);
    }

    // ---- 여러 날·세는 세트·루틴 기준 ----

    @Test
    @DisplayName("같은 부위를 여러 날 했으면 가장 늦은 날. 최근 세트 수도 같은 시각으로 센다")
    void sameMuscleSeveralDays() {
        at(1, "15:00:00");
        bring(-1, "1", sets(CHEST, 4));
        bring(0, "2", sets(CHEST, 3));

        assertThat(trainedAt(MuscleGroup.CHEST)).isEqualTo("15 18:00:00");
        assertThat(muscle(MuscleGroup.CHEST).recentSets()).as("그제 18시도 48시간 안").isEqualTo(7);
        at(1, "18:00:00");
        assertThat(muscle(MuscleGroup.CHEST).recentSets()).as("꼭 48시간이 지나면 빠진다").isEqualTo(3);
    }

    @Test
    @DisplayName("워밍업과 GTG는 가져온 기록이든 직접 기록이든 세지 않는다")
    void warmupAndGtgExcluded() {
        at(0, "20:00:00");
        bring(0, "1", exercise(CHEST, SetKind.WARMUP, 3), sets(BACK, 2));
        record(0, 0, QUADS, 3);

        assertThat(trainedAt(MuscleGroup.CHEST)).isNull();
        assertThat(trainedAt(MuscleGroup.QUADS)).isNull();
        assertThat(trainedAt(MuscleGroup.BACK)).isEqualTo("15 18:00:00");
    }

    @ParameterizedTest(name = "{0}일 {1}에 가져오면 {2}일 {3}까지 30%")
    @DisplayName("33시간 50분 24초까지 30%라 빠지고 1초 뒤 29%면 풀린다 — 18시로 본 것도, 가져온 시각으로 본 것도")
    @CsvSource({
            "1, 10:00:00, 2, 03:50:24, 03:50:25",
            "0, 09:00:00, 1, 18:50:24, 18:50:25"})
    void thresholdSecond(int importedOn, String importedAt, int day, String last30, String first29) {
        at(importedOn, importedAt);
        bring(0, "1", sets(CHEST, 3));
        // 등·하체는 전날 밤에 해서 쉰다 — 루틴에 남는 것은 가슴이 드느냐뿐이다
        at(day - 1, "22:00:00");
        record(day - 1, 2, BACK, 1);
        record(day - 1, 2, QUADS, 1);

        at(day, last30);
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(30);
        assertThat(excluded(MuscleGroup.CHEST)).isTrue();
        assertThat(routine()).isNotEmpty().doesNotContain("가슴");

        at(day, first29);
        assertThat(fatigue(MuscleGroup.CHEST)).isEqualTo(29);
        assertThat(excluded(MuscleGroup.CHEST)).isFalse();
        assertThat(routine()).contains("가슴");
    }

    // ---- 준비 ----

    private long newUser() {
        String email = "it" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        authService.signUp(email, "hunter2hunter2", "민석");
        long id = jdbc.queryForObject("select id from users where email = ?", Long.class, email);
        users.add(id);
        return id;
    }

    /** 시계를 운동한 날 + {@code day}일의 그 시각으로 */
    private static void at(int day, String time) {
        now = D.plusDays(day).atTime(LocalTime.parse(time)).atZone(SEOUL).toInstant();
    }

    private long exerciseId(String name) {
        return jdbc.queryForObject("select id from exercises where name_ko = ? and owner_id is null", Long.class, name);
    }

    private ImportExercise sets(String name, int count) {
        return exercise(name, SetKind.SET, count);
    }

    private ImportExercise exercise(String name, SetKind kind, int count) {
        ImportSet set = new ImportSet(kind, new BigDecimal("60"), 10, null, null);
        return new ImportExercise(name, exerciseId(name), false, Collections.nCopies(count, set));
    }

    /** 일지 하나를 지금 시각에 가져온다. 들어간 기록의 번호 */
    private long bring(int day, String number, ImportExercise... exercises) {
        importService.save(user, new ImportRequest(List.of(
                new ImportDay(D.plusDays(day), number, 40, List.of(exercises), null))));
        return jdbc.queryForObject("select id from workout_sessions where user_id = ? and performed_on = ?",
                Long.class, user, D.plusDays(day));
    }

    /** 앱에서 지금 시각에 직접 체크한다 */
    private void record(int day, int round, String name, int count) {
        long session = workoutService.openDay(user, new OpenDayRequest(D.plusDays(day))).session().id();
        for (int i = 0; i < count; i++) {
            workoutService.addSet(user, session, new CreateSetRequest(UUID.randomUUID(), exerciseId(name),
                    new BigDecimal("60"), 10, null, false, null, round, null, null, null));
        }
    }

    private void move(long session, int day) {
        workoutService.updateSession(user, session,
                new UpdateSessionRequest(null, D.plusDays(day), null, null, null));
    }

    private RecoveryMuscleResponse muscle(MuscleGroup group) {
        return recoveryService.recovery(user).muscles().stream()
                .filter(m -> m.key() == group).findFirst().orElseThrow();
    }

    /** 부위의 운동 시각 — "15 18:00:00"(일 시각). 없으면 null */
    private String trainedAt(MuscleGroup group) {
        return format(muscle(group).trainedAt());
    }

    private String recoveredAt(MuscleGroup group) {
        return format(muscle(group).recoveredAt());
    }

    private int fatigue(MuscleGroup group) {
        return muscle(group).fatiguePct();
    }

    private boolean excluded(MuscleGroup group) {
        return muscle(group).routineExcluded();
    }

    /** 지금 만든 오늘의 루틴에 든 부위 */
    private List<String> routine() {
        jdbc.update("delete from routines where user_id = ?", user);
        return routineService.createToday(user).routine().items().stream()
                .map(item -> item.muscleLabel()).distinct().collect(Collectors.toList());
    }

    /** 저장된 순서대로의 저장 시각 — 회복 계산이 바뀌어도 이 값은 그대로여야 한다 */
    private List<String> savedTimes() {
        return jdbc.queryForList("select to_char(w.recorded_at at time zone 'Asia/Seoul', 'DD HH24:MI:SS') "
                + "from workout_sets w join workout_sessions s on s.id = w.session_id "
                + "where s.user_id = ? order by w.recorded_at, w.id", String.class, user);
    }

    private static String format(OffsetDateTime time) {
        return time == null ? null : time.atZoneSameInstant(SEOUL).format(DateTimeFormatter.ofPattern("dd HH:mm:ss"));
    }
}
