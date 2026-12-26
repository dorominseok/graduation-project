package com.fitness.backend.analysis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.withSettings;

import com.fitness.backend.analysis.domain.BalancePair;
import com.fitness.backend.analysis.domain.BalanceSide;
import com.fitness.backend.analysis.domain.BalanceVerdict;
import com.fitness.backend.analysis.repository.MuscleSetCount;
import com.fitness.backend.analysis.repository.MuscleVolumeRepository;
import com.fitness.backend.analysis.service.AnalysisService;
import com.fitness.backend.analysis.web.AnalysisDtos.PairResponse;
import com.fitness.backend.common.config.AnalysisProperties;
import com.fitness.backend.workout.repository.WorkoutSessionRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * 균형은 반올림하기 전 세트 합으로 가른다(결정 기록 D-37) — 평균 기간이 달라져도 같은 기록이면 같은 답이다.
 *
 * <p>세트 수와 기간의 조합이 많아 DB 없이 저장소만 흉내 낸다. 합치고 맞대고 가르는 것은 실제 {@link AnalysisService}다.
 */
class BalanceByTotalsTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 26);
    private static final int MIN_DAYS = 7;
    private static final int MAX_DAYS = 28;

    private final MuscleVolumeRepository volumes = mock(MuscleVolumeRepository.class, withSettings().stubOnly());
    private final WorkoutSessionRepository sessions = mock(WorkoutSessionRepository.class, withSettings().stubOnly());
    private List<MuscleSetCount> rows = List.of();
    private int basisDays = MAX_DAYS;

    BalanceByTotalsTest() {
        when(volumes.aggregate(any(), any(), any())).thenAnswer(call -> rows);
        when(sessions.findFirstWorkingSetOn(any(), any())).thenAnswer(call -> TODAY.minusDays(basisDays - 1L));
    }

    // ── 기간

    @ParameterizedTest(name = "{0} {1} : {2} → {3} {4}")
    @CsvSource({
            "PUSH_PULL,     2,   1, BALANCED,   2.00",
            "PUSH_PULL,     6,   3, BALANCED,   2.00",   // 전에는 8일 2.04 불균형, 25일 2.13 불균형, 28일 1.88 정상
            "PUSH_PULL,    40,  20, BALANCED,   2.00",
            "PUSH_PULL,     5,   3, BALANCED,   1.67",
            "PUSH_PULL,    13,   6, IMBALANCED, 2.17",
            "UPPER_LOWER,   6,   1, BALANCED,   2.00",
            "UPPER_LOWER,   7,   1, IMBALANCED, 2.33",   // 전에는 27·28일에 2.00 정상
            "UPPER_LOWER,   2,   3, IMBALANCED, 4.50",
            "UPPER_LOWER, 202, 135, IMBALANCED, 2.00",   // 정확히는 2.00495…배
    })
    @DisplayName("같은 세트면 평균 기간이 7~28일 가운데 무엇이든 판정과 비율이 같다")
    void sameTotalsSameAnswer(BalancePair pair, int left, int right, BalanceVerdict verdict, BigDecimal ratio) {
        AnalysisService analysis = analysis("2.0");
        for (int days = MIN_DAYS; days <= MAX_DAYS; days++) {
            PairResponse result = balance(analysis, pair, left, right, days);
            assertThat(result.verdict()).as("%d일", days).isEqualTo(verdict);
            assertThat(result.ratio()).as("%d일", days).isEqualByComparingTo(ratio);
        }
    }

    @ParameterizedTest(name = "기준 {0}배")
    @ValueSource(strings = {"2.0", "1.5", "2.5", "3.0"})
    @DisplayName("0~30세트의 모든 조합과 기간에서, 정수로 따로 낸 답과 판정·비율·많은 쪽이 같다 — 기준을 바꿔도")
    void matchesIntegerReference(BigDecimal threshold) {
        AnalysisService analysis = analysis(threshold.toString());
        List<String> wrong = new ArrayList<>();
        for (BalancePair pair : BalancePair.values()) {
            for (int left = 0; left <= 30; left++) {
                for (int right = 0; right <= 30; right++) {
                    for (int days = MIN_DAYS; days <= MAX_DAYS; days++) {
                        PairResponse actual = balance(analysis, pair, left, right, days);
                        if (!expected(pair, left, right, threshold).equals(summary(actual))) {
                            wrong.add("%s %d:%d %d일 %s".formatted(pair, left, right, days, summary(actual)));
                        }
                    }
                }
            }
        }
        assertThat(wrong).isEmpty();
    }

    /** 부위 수는 여기 따로 적는다 — 구성이 바뀌면 이 테스트가 알려 준다 */
    private static String expected(BalancePair pair, int left, int right, BigDecimal threshold) {
        long a = (long) left * (pair == BalancePair.PUSH_PULL ? 3 : 2);
        long b = (long) right * (pair == BalancePair.PUSH_PULL ? 3 : 6);
        if (a == 0 && b == 0) {
            return "INSUFFICIENT_DATA null null";
        }
        BalanceSide side = a >= b ? pair.left() : pair.right();
        long bigger = Math.max(a, b);
        long smaller = Math.min(a, b);
        if (smaller == 0) {
            return "IMBALANCED null " + side;
        }
        // 기준은 소수 한 자리라 열 배 하면 정수다
        boolean over = bigger * 10 > smaller * threshold.movePointRight(1).longValueExact();
        return "%s %s %s".formatted(over ? BalanceVerdict.IMBALANCED : BalanceVerdict.BALANCED,
                new BigDecimal(bigger).divide(new BigDecimal(smaller), 2, RoundingMode.HALF_UP), side);
    }

    private static String summary(PairResponse pair) {
        return "%s %s %s".formatted(pair.verdict(), pair.ratio(), pair.biggerSide());
    }

    // ── 배수·많은 쪽·평균

    @ParameterizedTest(name = "{0}")
    @EnumSource(BalancePair.class)
    @DisplayName("같은 비율로 세트가 늘어도 판정이 그대로다")
    void scalingChangesNothing(BalancePair pair) {
        AnalysisService analysis = analysis("2.0");
        for (int left = 1; left <= 14; left++) {
            for (int right = 1; right <= 7; right++) {
                String once = summary(balance(analysis, pair, left, right, 25));
                for (int times : new int[] {2, 7, 50}) {
                    assertThat(summary(balance(analysis, pair, left * times, right * times, 25)))
                            .as("%d:%d × %d", left, right, times).isEqualTo(once);
                }
            }
        }
    }

    @ParameterizedTest(name = "상체 {0} : 하체 {1}")
    @CsvSource({"3, 1", "12, 4", "39, 13"})
    @DisplayName("부위당 세트가 같으면 1.00배이고 많은 쪽은 왼쪽(상체)이다 — 전에는 12:4가 기간에 따라 하체 1.03배였다")
    void tieGoesLeft(int upper, int lower) {
        AnalysisService analysis = analysis("2.0");
        for (int days = MIN_DAYS; days <= MAX_DAYS; days++) {
            assertThat(summary(balance(analysis, BalancePair.UPPER_LOWER, upper, lower, days)))
                    .as("%d일", days).isEqualTo("BALANCED 1.00 UPPER");
        }
    }

    @Test
    @DisplayName("화면에 적는 주당 평균은 그대로 소수 1자리다 — 6:3은 28일이면 0.5와 0.3이고 비율은 2배다")
    void averagesStayRounded() {
        PairResponse pair = balance(analysis("2.0"), BalancePair.PUSH_PULL, 6, 3, 28);
        assertThat(pair.left().weeklySets()).isEqualByComparingTo("1.5");
        assertThat(pair.right().weeklySets()).isEqualByComparingTo("0.8");
        assertThat(pair.left().perMuscleSets()).isEqualByComparingTo("0.5");
        assertThat(pair.right().perMuscleSets()).isEqualByComparingTo("0.3");
        assertThat(pair.ratio()).isEqualByComparingTo("2.00");
        assertThat(pair.verdict()).isEqualTo(BalanceVerdict.BALANCED);
    }

    // ── 도우미

    private AnalysisService analysis(String threshold) {
        AnalysisProperties properties = new AnalysisProperties(4,
                new AnalysisProperties.Volume(BigDecimal.valueOf(4), BigDecimal.TEN, BigDecimal.valueOf(20)),
                new BigDecimal(threshold), 6, 12, MIN_DAYS,
                Duration.ofMinutes(30), Duration.ofSeconds(90), Duration.ofHours(4));
        return new AnalysisService(volumes, sessions, properties, null, Clock.systemUTC());
    }

    /** 왼쪽은 가슴, 오른쪽은 등이나 앞허벅지로 채운다 */
    private PairResponse balance(AnalysisService analysis, BalancePair pair, int left, int right, int days) {
        rows = List.of(new MuscleSetCount("chest", null, left),
                new MuscleSetCount(pair == BalancePair.PUSH_PULL ? "lats" : "quadriceps", null, right));
        basisDays = days;
        return analysis.balance(1L, null, TODAY).pairs().get(pair.ordinal());
    }
}
