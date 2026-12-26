package com.fitness.backend.analysis.web;

import com.fitness.backend.analysis.domain.BalancePair;
import com.fitness.backend.analysis.domain.BalanceSide;
import com.fitness.backend.analysis.domain.BalanceVerdict;
import com.fitness.backend.analysis.domain.ConfidenceLevel;
import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.domain.RecoveryState;
import com.fitness.backend.analysis.domain.SummaryBadge;
import com.fitness.backend.analysis.domain.TierGroup;
import com.fitness.backend.analysis.domain.VolumeVerdict;
import com.fitness.backend.routine.domain.RoutineExclusion;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * 분석 API 응답. 합산·구간 분류·배지·신뢰도는 서버가 완성해서 준다 — 화면은 그리기만 한다.
 */
public final class AnalysisDtos {

    private AnalysisDtos() {
    }

    @Schema(description = "부위별 볼륨과 4단계 부족 판정")
    public record MuscleVolumeResponse(
            LocalDate referenceDate,
            int periodWeeks,
            @Schema(description = "집계 구간 시작일. 양끝 포함이라 periodTo - periodFrom + 1 = weeks × 7")
            LocalDate periodFrom,
            LocalDate periodTo,
            @Schema(description = "주당 평균을 낼 때 나눈 일수. 본세트를 시작한 지 4주가 안 됐으면 처음 한 날부터 센 일수(최소 7), 아니면 28")
            int basisDays,
            @Schema(description = "basisDays의 시작일. periodTo - basisDays + 1")
            LocalDate basisFrom,
            @Schema(description = "어깨 앞뒤 구분이 선 상태인지. false면 화면이 어깨 판정을 참고치로 낮춰 표시한다")
            boolean shoulderSplitResolved,
            ConfidenceResponse confidence,
            @Schema(description = "상위 6종. 항상 6개, 고정 순서") List<TierResponse> tiers,
            @Schema(description = "종아리·전완. 판정하지 않고 세트 수만 준다") List<DisplayOnlyResponse> displayOnly,
            @Schema(description = "주당 운동 일수와, 루틴을 따를 때 부위당 채울 수 있는 주 세트의 최대") FrequencyResponse frequency) {
    }

    /**
     * 주당 운동 일수. 오늘의 루틴도 이 값으로 부위당 세트를 정한다.
     *
     * <p>루틴은 하루 {@code dailyMaxSets}세트까지라 일주일에 담을 수 있는 양이 주당 일수에 묶인다. 주 3일이면
     * 부위당 주 평균 6세트가 최대라 주 목표(10)에 못 닿고 판정이 "권장 이하"에 머문다 — 화면이 그 이유를 적는다.
     */
    public record FrequencyResponse(
            @Schema(description = "본세트를 한 날이 적어 주당 일수를 모르면 false. 그때 daysPerWeek는 기본값(5)이다") boolean known,
            int daysPerWeek,
            @Schema(description = "루틴의 하루 상한") int dailyMaxSets,
            @Schema(description = "주당 일수 × 하루 상한 ÷ 판정 부위 9개. 소수 1자리") BigDecimal maxWeeklySetsPerMuscle,
            @Schema(description = "부위당 주 목표(최적 하한)") int targetWeeklySets,
            @Schema(description = "모든 판정 부위가 주 목표에 닿는 주당 일수") int daysForTarget) {
    }

    public record ConfidenceResponse(
            ConfidenceLevel level,
            @Schema(description = "집계 기간에 본세트를 한 날 수. 워밍업만·GTG만 한 날은 빠져 기록 목록의 날 수와 다를 수 있다")
            int workoutDayCount,
            int threshold,
            @Schema(description = "LOW일 때만 채운다. 충분하면 화면에 띄울 말이 없다")
            String message) {
    }

    public record TierResponse(
            TierGroup key,
            String label,
            @Schema(description = "하위 합의 주당 평균. 소수 1자리") BigDecimal weeklySets,
            long totalSets,
            boolean hasChildren,
            @Schema(description = "하위가 1개일 때만 값. 2개면 null — 상위엔 판정을 붙이지 않는다")
            VolumeVerdict verdict,
            String verdictLabel,
            @Schema(description = "하위가 2개일 때만 값. 하위 중 가장 나쁜 상태 요약")
            SummaryBadge summaryBadge,
            String summaryBadgeLabel,
            @Schema(description = "실제 판정 단위. 여기엔 verdict가 항상 있다") List<ChildResponse> children) {
    }

    public record ChildResponse(
            MuscleGroup key,
            String label,
            BigDecimal weeklySets,
            long totalSets,
            VolumeVerdict verdict,
            String verdictLabel) {
    }

    public record DisplayOnlyResponse(
            MuscleGroup key,
            String label,
            BigDecimal weeklySets,
            long totalSets) {
    }

    @Schema(description = "밀기/당기기 · 상체/하체 균형")
    public record BalanceResponse(
            LocalDate referenceDate,
            int periodWeeks,
            @Schema(description = "주당 평균을 낼 때 나눈 일수. muscle-volume과 같다") int basisDays,
            @Schema(description = "이 배수를 넘으면 불균형") BigDecimal ratioThreshold,
            boolean shoulderSplitResolved,
            List<PairResponse> pairs) {
    }

    public record PairResponse(
            BalancePair key,
            String label,
            SideResponse left,
            SideResponse right,
            @Schema(description = "부위당 세트가 많은 쪽. 같으면 left, 양쪽 다 0이면 null") BalanceSide biggerSide,
            @Schema(description = "큰 쪽 ÷ 작은 쪽을 소수 2자리로 반올림한 표시용 값. 작은 쪽이 0이면 null. "
                    + "verdict는 반올림 전 값으로 정하므로 이 값으로 다시 판정하지 않는다 — 기준을 아주 조금 넘으면 "
                    + "2.00이면서 IMBALANCED다")
            BigDecimal ratio,
            @Schema(description = "true면 화면은 비율 대신 '계산 불가'로 적는다") boolean smallerSideZero,
            BalanceVerdict verdict,
            String verdictLabel) {
    }

    public record SideResponse(
            BalanceSide key,
            String label,
            @Schema(description = "구성 부위의 주당 세트 합") BigDecimal weeklySets,
            @Schema(description = "부위당 주 평균 세트, 소수 1자리. ratio는 이 값이 아니라 반올림 전 세트 합으로 낸다")
            BigDecimal perMuscleSets,
            @Schema(description = "합산에 쓴 판정 부위. 근거 표시용") List<MuscleGroup> components) {
    }

    /** 부위별 회복 상태(「회복지도_설계서」 4장). */
    public record RecoveryResponse(
            @Schema(description = "기준일(오늘)") LocalDate date,
            @Schema(description = "마지막으로 운동한 시각부터 피로가 100% → 0%로 주는 시간 — 루틴과 같은 값") int recoveryHours,
            @Schema(description = "피로가 이만큼(%) 남은 부위와 그 묶음은 오늘 루틴에서 빠진다") int routineThresholdPct,
            @Schema(description = "11개 부위. MuscleGroup 순서로 항상 모두 온다") List<RecoveryMuscleResponse> muscles) {
    }

    public record RecoveryMuscleResponse(
            MuscleGroup key,
            String label,
            @Schema(description = "부족 판정 대상인지. 종아리·전완은 false") boolean judged,
            RecoveryState state,
            String stateLabel,
            @Schema(description = "최근 4주 안의 마지막 운동일. 없으면 null") LocalDate lastTrainedOn,
            @Schema(description = "마지막 운동일부터 오늘까지 일수. 오늘 했으면 0, 없으면 null") Long daysSince,
            @Schema(description = "마지막으로 운동한 시각. 나중에 입력한 기록과 가져온 기록은 그날 18시로 보고, 그날 오전에 가져온 기록은 "
                    + "가져온 시각으로 본다. 언제 물어도 같은 값이라, 오늘 18시로 본 기록은 18시 전에 아직 오지 않은 시각이다(그동안 피로 100). "
                    + "회복 시간보다 오래됐거나 없으면 null")
            OffsetDateTime trainedAt,
            @Schema(description = "응답 시각에 남은 피로(0~100). 운동 직후 100, recoveryHours가 지나면 0") int fatiguePct,
            @Schema(description = "피로가 0이 되는 시각(trainedAt + recoveryHours). trainedAt이 없으면 null") OffsetDateTime recoveredAt,
            @Schema(description = "회복 시간(recoveryHours) 안에 한 본세트 수") long recentSets,
            @Schema(description = "회복 때문에 오늘 루틴에서 빠지는지. 루틴과 같은 함수로 정한다. 종아리·전완은 루틴이 원래 고르지 않아 늘 false")
            boolean routineExcluded,
            @Schema(description = "빠지는 이유. SELF_RECOVERING 이 부위가 회복 중 / BUNDLE_RECOVERING 같은 묶음의 다른 부위가 회복 중. 안 빠지면 null")
            RoutineExclusion.Reason routineExclusionReason,
            @Schema(description = "BUNDLE_RECOVERING일 때 같은 묶음에서 회복 중인 부위. 그 밖에는 빈 배열")
            List<MuscleGroup> routineExcludedBy) {
    }
}
