package com.fitness.backend.analysis;

import static org.assertj.core.api.Assertions.assertThat;

import com.fitness.backend.analysis.domain.BalanceVerdict;
import com.fitness.backend.analysis.domain.ConfidenceLevel;
import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.repository.MuscleVolumeRepository;
import com.fitness.backend.analysis.service.AnalysisService;
import com.fitness.backend.analysis.web.AnalysisDtos.ChildResponse;
import com.fitness.backend.analysis.web.AnalysisDtos.MuscleVolumeResponse;
import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.importing.domain.SetKind;
import com.fitness.backend.importing.service.ImportService;
import com.fitness.backend.importing.web.ImportDtos.ImportDay;
import com.fitness.backend.importing.web.ImportDtos.ImportExercise;
import com.fitness.backend.importing.web.ImportDtos.ImportRequest;
import com.fitness.backend.importing.web.ImportDtos.ImportSet;
import com.fitness.backend.workout.repository.WorkoutSessionRepository;
import com.fitness.backend.workout.service.WorkoutService;
import com.fitness.backend.workout.web.WorkoutDtos.CreateSetRequest;
import com.fitness.backend.workout.web.WorkoutDtos.OpenDayRequest;
import com.fitness.backend.workout.web.WorkoutDtos.UpdateSessionRequest;
import com.fitness.backend.workout.web.WorkoutDtos.UpdateSetRequest;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

/**
 * 분석은 본세트를 한 날만 센다(결정 기록 D-36) — 신뢰도의 날 수, 주당 평균의 시작일, 주당 일수. 본세트는 GTG가 아닌
 * 회차의, 워밍업이 아닌 세트다. 실패·드롭·시간·맨몸·어시스트 세트도, 판정하지 않는 종아리도 본세트다.
 *
 * <p>쉰 기간이 평균에서 사라지지 않는지(LOG-31)도 여기서 본다. 운동한 날 수로 나누게 바꾸면 깨진다.
 */
@SpringBootTest
@Transactional
class WorkingSetDaysTest {

    /** 자정을 넘기며 돌아도 앞날이 되지 않게 어제로 둔다 */
    private static final LocalDate TODAY = LocalDate.now(ZoneId.of("Asia/Seoul")).minusDays(1);
    private static final int GTG = 0;

    @Autowired WorkoutService workouts;
    @Autowired ImportService imports;
    @Autowired AnalysisService analysis;
    @Autowired WorkoutSessionRepository sessions;
    @Autowired MuscleVolumeRepository volumes;
    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;

    private Long me;
    private long bench;
    private long squat;
    private long pullUp;

    @BeforeEach
    void setUp() {
        me = signUp();
        bench = builtinId("바벨 벤치프레스");
        squat = builtinId("바벨 스쿼트");
        pullUp = builtinId("풀업");
    }

    // ── 날 수 · 신뢰도

    @ParameterizedTest(name = "{0}일")
    @ValueSource(ints = {1, 6, 28})
    @DisplayName("워밍업만 며칠을 해도 분석할 날은 0일이다 — 믿을 만하다고도, 주 N일 한다고도 하지 않는다")
    void warmupOnlyDaysAreNotSamples(int days) {
        for (int ago = 0; ago < days; ago++) {
            sets(ago, bench, 1, true, 2);
        }

        MuscleVolumeResponse volume = volume();
        assertThat(volume.confidence().workoutDayCount()).isZero();
        assertThat(volume.confidence().level()).isEqualTo(ConfidenceLevel.LOW);
        assertThat(volume.basisDays()).as("분석할 기록이 없을 때와 같다").isEqualTo(28);
        assertThat(volume.frequency().known()).isFalse();
        assertThat(analysis.balance(me, null, TODAY).pairs())
                .allSatisfy(pair -> assertThat(pair.verdict()).isEqualTo(BalanceVerdict.INSUFFICIENT_DATA));
    }

    @Test
    @DisplayName("본세트 5일에 워밍업만 하루 — 5일이라 신뢰도가 낮다. 그날 본세트를 하나 하면 6일이라 넘는다")
    void warmupOnlyDayDoesNotReachTheThreshold() {
        for (int ago = 1; ago <= 5; ago++) {
            sets(ago, bench, 1, false, 3);
        }
        sets(0, bench, 1, true, 2);

        assertThat(volume().confidence().workoutDayCount()).isEqualTo(5);
        assertThat(volume().confidence().level()).isEqualTo(ConfidenceLevel.LOW);

        sets(0, bench, 1, false, 1);

        assertThat(volume().confidence().workoutDayCount()).isEqualTo(6);
        assertThat(volume().confidence().level()).isEqualTo(ConfidenceLevel.NORMAL);
    }

    @ParameterizedTest(name = "{0} → {3}일")
    @CsvSource({
            // 이름, 일반 회차(워밍업 w · 본세트 n), GTG 회차, 본세트를 한 날
            "한 회차에 워밍업과 본세트,          w1 n1, ,   1",
            "1회차 워밍업 2회차 본세트,          w1 n2, ,   1",
            "1회차 본세트 2회차 워밍업,          n1 w2, ,   1",
            "본세트 세 회차,                     n1 n2 n3, , 1",
            "본세트와 GTG,                       n1,    n,  1",
            "일반 워밍업과 GTG 본세트,           w1,    n,  0",
            "일반 워밍업과 GTG 워밍업,           w1,    w,  0",
            "워밍업만,                           w1 w2, ,   0",
            "GTG만,                              ,      n,  0",
    })
    @DisplayName("같은 날에 섞여 있으면 — 본세트가 하나라도 있으면 하루, 없으면 0일")
    void mixedOnOneDay(String name, String normal, String gtg, int expected) {
        for (String set : normal == null ? new String[0] : normal.trim().split(" ")) {
            sets(0, bench, set.charAt(1) - '0', set.charAt(0) == 'w', 1);
        }
        if (gtg != null) {
            sets(0, pullUp, GTG, gtg.trim().equals("w"), 2);
        }

        assertThat(volume().confidence().workoutDayCount()).isEqualTo(expected);
        assertSameDaysAsVolume();
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = {"바벨 벤치프레스", "풀업", "중량 풀업", "어시스트 풀업 머신", "플랭크", "스탠딩 카프레이즈"})
    @DisplayName("무게·맨몸·중량 맨몸·어시스트(체중 없이)·시간·종아리 — 모두 본세트를 한 날이다")
    void everyKindOfExerciseCounts(String exercise) {
        sets(0, builtinId(exercise), 1, false, 1);

        assertThat(volume().confidence().workoutDayCount()).isEqualTo(1);
        assertSameDaysAsVolume();
    }

    @Test
    @DisplayName("실패 세트만 있어도, 가져온 드롭 세트만 있어도 본세트를 한 날이다")
    void failAndDropSetsAreWorkingSets() {
        workouts.addSet(me, open(0), new CreateSetRequest(
                UUID.randomUUID(), bench, BigDecimal.valueOf(60), 7, null, false, 10, 1, null, null, null));
        journal(2, "1", squat, SetKind.DROP, SetKind.DROP);

        assertThat(volume().confidence().workoutDayCount()).isEqualTo(2);
        assertSameDaysAsVolume();
    }

    // ── 주당 평균의 기간

    @ParameterizedTest(name = "D-{0} 워밍업만")
    @ValueSource(ints = {6, 7, 13, 27, 28, 56})
    @DisplayName("워밍업만 한 날은 평균의 시작일이 아니다 — 오늘 6세트면 7일로 나눠 주 6세트")
    void warmupOnlyDayDoesNotStartTheAverage(int warmupAgo) {
        sets(warmupAgo, bench, 1, true, 2);
        sets(0, bench, 1, false, 6);

        assertThat(volume().basisDays()).isEqualTo(7);
        assertThat(chest()).isEqualByComparingTo("6.0");
    }

    @ParameterizedTest(name = "D-{0}부터 → {1}일로 나눠 {2}세트")
    @CsvSource({"6, 7, 7.0", "7, 8, 6.1", "13, 14, 3.5", "26, 27, 1.8", "27, 28, 1.8", "28, 28, 1.5", "60, 28, 1.5"})
    @DisplayName("본세트를 한 세트라도 한 날부터는 쉰 날도 센다 — 최소 7일, 최대 28일")
    void restDaysAfterTheFirstWorkingSetCount(int firstAgo, int basis, String weekly) {
        sets(firstAgo, bench, 1, false, 1);
        sets(0, bench, 1, false, 6);

        assertThat(volume().basisDays()).isEqualTo(basis);
        assertThat(chest()).isEqualByComparingTo(weekly);
    }

    @Test
    @DisplayName("두 달 전에 워밍업만 하고 열흘 전에 처음 본세트를 했으면 11일로 나눈다")
    void startsAtTheFirstWorkingSet() {
        sets(60, bench, 1, true, 2);
        sets(10, bench, 1, false, 4);
        sets(0, bench, 1, false, 4);

        assertThat(volume().basisDays()).isEqualTo(11);
        assertThat(volume().basisFrom()).isEqualTo(TODAY.minusDays(10));
        assertThat(chest()).isEqualByComparingTo("5.1");
    }

    @Test
    @DisplayName("본세트를 시작한 뒤 사이사이 워밍업만 한 날이 있어도 기간은 그대로 흐른다")
    void warmupOnlyDaysInBetweenChangeNothing() {
        sets(20, bench, 1, false, 4);
        sets(2, squat, 1, false, 4);
        sets(0, bench, 1, false, 4);
        MuscleVolumeResponse without = volume();

        sets(15, bench, 1, true, 2);
        sets(9, squat, 1, true, 2);

        assertThat(volume().basisDays()).isEqualTo(21);
        assertThat(volume()).isEqualTo(without);
    }

    // ── 고치고 지우고 가져오기

    @Test
    @DisplayName("첫 본세트를 워밍업으로 바꾸거나 날짜를 옮기거나 지우면 시작일이 따라 바뀐다 — 저장된 값이 없어 바로 반영된다")
    void editsMoveTheStart() {
        Long first = set(13, bench, 1, false);
        sets(0, bench, 1, false, 6);
        assertThat(volume().basisDays()).isEqualTo(14);

        workouts.updateSet(me, open(13), first, new UpdateSetRequest(null, null, null, true, null, null, null, null));
        assertThat(volume().basisDays()).isEqualTo(7);
        assertThat(volume().confidence().workoutDayCount()).isEqualTo(1);

        workouts.updateSet(me, open(13), first, new UpdateSetRequest(null, null, null, false, null, null, null, null));
        workouts.updateSession(me, open(13), new UpdateSessionRequest(null, TODAY.minusDays(9), null, null, null));
        assertThat(volume().basisDays()).isEqualTo(10);

        workouts.deleteSet(me, open(9), first);
        assertThat(volume().basisDays()).isEqualTo(7);
        assertThat(volume().confidence().workoutDayCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("가져온 일지도 같다 — 워밍업만 있는 일지는 다시 붙여넣어도 0일, 같은 날 본세트가 든 일지가 오면 하루")
    void importedJournals() {
        journal(13, "1", bench, SetKind.WARMUP, SetKind.WARMUP);
        journal(13, "1", bench, SetKind.WARMUP, SetKind.WARMUP);
        sets(0, bench, 1, false, 6);
        assertThat(volume().confidence().workoutDayCount()).isEqualTo(1);
        assertThat(volume().basisDays()).isEqualTo(7);

        journal(13, "2", squat, SetKind.WARMUP, SetKind.SET);
        assertThat(volume().confidence().workoutDayCount()).isEqualTo(2);
        assertThat(volume().basisDays()).isEqualTo(14);
        assertSameDaysAsVolume();
    }

    // ── 도우미

    /** 본세트를 한 날의 조건이 부위별 세트를 세는 조건과 어긋나지 않는지 — 세트가 잡힌 날의 수와 같아야 한다 */
    private void assertSameDaysAsVolume() {
        LocalDate from = TODAY.minusDays(27);
        long daysWithSets = volumes.aggregateByDay(me, from, TODAY).stream().map(row -> row.performedOn()).distinct().count();
        assertThat((long) sessions.countWorkingSetDays(me, from, TODAY)).isEqualTo(daysWithSets);
    }

    private MuscleVolumeResponse volume() {
        return analysis.muscleVolume(me, null, TODAY);
    }

    private BigDecimal chest() {
        return volume().tiers().stream().flatMap(tier -> tier.children().stream())
                .filter(child -> child.key() == MuscleGroup.CHEST).map(ChildResponse::weeklySets).findFirst().orElseThrow();
    }

    private Long open(int ago) {
        return workouts.openDay(me, new OpenDayRequest(TODAY.minusDays(ago))).session().id();
    }

    private void sets(int ago, long exerciseId, int round, boolean warmup, int count) {
        for (int i = 0; i < count; i++) {
            set(ago, exerciseId, round, warmup);
        }
    }

    private Long set(int ago, long exerciseId, int round, boolean warmup) {
        String type = jdbc.queryForObject("select measure_type from exercises where id = ?", String.class, exerciseId);
        boolean timed = type.equals("TIME");
        BigDecimal weight = type.equals("BODYWEIGHT_REPS") || timed ? null : BigDecimal.valueOf(20);
        return workouts.addSet(me, open(ago), new CreateSetRequest(UUID.randomUUID(), exerciseId, weight,
                timed ? null : 5, timed ? 60 : null, warmup, null, round, null, null, null)).set().id();
    }

    private void journal(int ago, String number, long exerciseId, SetKind... kinds) {
        List<ImportSet> sets = Arrays.stream(kinds)
                .map(kind -> new ImportSet(kind, BigDecimal.valueOf(50), 5, null, null)).toList();
        imports.save(me, new ImportRequest(List.of(new ImportDay(TODAY.minusDays(ago), number, 30,
                List.of(new ImportExercise("종목", exerciseId, false, sets)), null))));
    }

    private Long signUp() {
        return auth.signUp("w" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "hunter2hunter2", "민석")
                .user().getId();
    }

    private long builtinId(String nameKo) {
        return jdbc.queryForObject("select id from exercises where owner_id is null and name_ko = ?", Long.class, nameKo);
    }
}
