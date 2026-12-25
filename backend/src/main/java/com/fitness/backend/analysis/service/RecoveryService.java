package com.fitness.backend.analysis.service;

import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.domain.RecoveryEvaluation;
import com.fitness.backend.analysis.domain.RecoveryState;
import com.fitness.backend.analysis.repository.MuscleDaySetCount;
import com.fitness.backend.analysis.repository.MuscleVolumeRepository;
import com.fitness.backend.analysis.web.AnalysisDtos.RecoveryMuscleResponse;
import com.fitness.backend.analysis.web.AnalysisDtos.RecoveryResponse;
import com.fitness.backend.common.config.AnalysisProperties;
import com.fitness.backend.routine.RoutineProperties;
import com.fitness.backend.routine.domain.RoutineExclusion;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 부위별 회복 상태(「회복지도_설계서」, 결정 기록 D-27).
 *
 * <p>그 부위를 마지막으로 운동한 시각이 피로 100%이고 회복 시간(48시간) 동안 고르게 줄어 0%가 된다. 회복 시간과 루틴 기준(30%)은
 * <b>루틴 설정에서 받는다</b>({@code app.routine.recovery-hours}, {@code recovery-threshold-pct}) — 지도가 루틴과 다른 값을
 * 쓰면 루틴이 빼는 부위를 지도는 회복됐다고 한다. 마지막 운동일(날짜)을 찾는 기간은 분석과 같은 {@code app.analysis.weeks}주다.
 *
 * <p>화면은 받은 운동 시각으로 1분마다 피로를 다시 계산한다. 그래서 운동 시각과 회복 시각은 언제 물어도 같아야 하고, 묻는 때에
 * 따라 달라지는 것은 피로·상태·루틴 제외뿐이다(D-32).
 *
 * <p>"오늘 루틴에서 빠지는지"도 루틴과 같은 함수({@link RoutineExclusion}, {@link RecoveryEvaluation#recovering})로 정한다.
 * 루틴은 회복 중인 부위의 묶음을 통째로 빼므로, 회복된 삼두도 가슴 때문에 빠질 수 있다.
 */
@Service
@Transactional(readOnly = true)
public class RecoveryService {

    private final MuscleVolumeRepository volumeRepository;
    private final TrainingTimes trainingTimes;
    private final AnalysisProperties analysisProperties;
    private final RoutineProperties routineProperties;
    private final Clock clock;

    public RecoveryService(MuscleVolumeRepository volumeRepository,
                           TrainingTimes trainingTimes,
                           AnalysisProperties analysisProperties,
                           RoutineProperties routineProperties,
                           Clock clock) {
        this.volumeRepository = volumeRepository;
        this.trainingTimes = trainingTimes;
        this.analysisProperties = analysisProperties;
        this.routineProperties = routineProperties;
        this.clock = clock;
    }

    public RecoveryResponse recovery(Long userId) {
        OffsetDateTime now = OffsetDateTime.now(clock);
        LocalDate today = now.toLocalDate();
        int recoveryHours = routineProperties.recoveryHours();
        int threshold = routineProperties.recoveryThresholdPct();

        // 마지막 운동일(날짜) — 카드의 "며칠 전"을 4주까지 보여 준다
        LocalDate from = today.minusDays(analysisProperties.weeks() * 7L - 1);
        Map<MuscleGroup, LocalDate> lastTrainedOn = new EnumMap<>(MuscleGroup.class);
        for (MuscleDaySetCount row : volumeRepository.aggregateByDay(userId, from, today)) {
            MuscleGroup.of(row.primaryMuscle(), row.deltRegion()).ifPresent(group ->
                    lastTrainedOn.merge(group, row.performedOn(), (a, b) -> a.isAfter(b) ? a : b));
        }

        // 마지막 운동 시각과 피로
        Map<MuscleGroup, TrainingTimes.Recent> recent = trainingTimes.recent(userId, now, recoveryHours);
        Set<MuscleGroup> recovering = EnumSet.noneOf(MuscleGroup.class);
        recent.forEach((group, r) -> {
            if (RecoveryEvaluation.recovering(r.trainedAt(), now, recoveryHours, threshold)) {
                recovering.add(group);
            }
        });
        Map<MuscleGroup, RoutineExclusion.Excluded> excluded = RoutineExclusion.of(recovering);

        List<RecoveryMuscleResponse> muscles = new ArrayList<>();
        for (MuscleGroup group : MuscleGroup.values()) {
            LocalDate lastOn = lastTrainedOn.get(group);
            TrainingTimes.Recent r = recent.get(group);
            int fatigue = r == null ? 0 : RecoveryEvaluation.fatiguePct(r.trainedAt(), now, recoveryHours);
            // 회복 시간이 다 지난 부위는 시각을 싣지 않는다 — 화면은 그 부위를 "회복됨"으로만 보인다
            OffsetDateTime trainedAt = fatigue > 0 ? r.trainedAt() : null;
            RecoveryState state = RecoveryEvaluation.stateOf(fatigue);
            RoutineExclusion.Excluded exclusion = excluded.get(group);
            muscles.add(new RecoveryMuscleResponse(
                    group, group.label(), group.judged(), state, state.label(), lastOn,
                    lastOn == null ? null : RecoveryEvaluation.daysSince(lastOn, today),
                    trainedAt, fatigue, RecoveryEvaluation.recoveredAt(trainedAt, recoveryHours),
                    r == null || fatigue == 0 ? 0 : r.recentSets(),
                    exclusion != null,
                    exclusion == null ? null : exclusion.reason(),
                    exclusion == null ? List.of() : exclusion.causes()));
        }
        return new RecoveryResponse(today, recoveryHours, threshold, List.copyOf(muscles));
    }
}
