package com.fitness.backend.analysis.service;

import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.domain.RecoveryEvaluation;
import com.fitness.backend.analysis.repository.MuscleSetTime;
import com.fitness.backend.analysis.repository.MuscleVolumeRepository;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.EnumMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * 부위별 마지막 운동 시각과 최근 세트 수(결정 기록 D-27). 회복 지도({@link RecoveryService})와 오늘의 루틴이 같이 쓴다 —
 * 둘이 따로 세면 "지도는 피로 20%라는데 루틴은 뺀다"가 생긴다.
 *
 * <p>세트 조건은 분석과 같다 — 본세트만, GTG 제외, 종목의 주동근 하나로 센다.
 */
@Component
public class TrainingTimes {

    private final MuscleVolumeRepository volumeRepository;
    private final Clock clock;

    public TrainingTimes(MuscleVolumeRepository volumeRepository, Clock clock) {
        this.volumeRepository = volumeRepository;
        this.clock = clock;
    }

    /**
     * @param trainedAt  마지막으로 운동한 시각({@link RecoveryEvaluation#trainedAt})
     * @param recentSets 회복 시간 안(지금부터 {@code recoveryHours} 전 이후)에 한 본세트 수
     */
    public record Recent(OffsetDateTime trainedAt, long recentSets) {
    }

    /**
     * 회복 시간 안팎을 넉넉히 덮는 기간(운동한 날 기준 {@code recoveryHours}/24 + 2일)의 세트로 센다. 그보다 오래된
     * 부위는 피로가 0이라 여기 없다.
     */
    public Map<MuscleGroup, Recent> recent(Long userId, OffsetDateTime now, int recoveryHours) {
        LocalDate to = now.atZoneSameInstant(clock.getZone()).toLocalDate();
        LocalDate from = to.minusDays(Math.max(0, recoveryHours) / 24 + 2L);
        OffsetDateTime windowStart = now.minusHours(Math.max(0, recoveryHours));

        Map<MuscleGroup, OffsetDateTime> last = new EnumMap<>(MuscleGroup.class);
        Map<MuscleGroup, Long> sets = new EnumMap<>(MuscleGroup.class);
        for (MuscleSetTime row : volumeRepository.recentSetTimes(userId, from, to)) {
            MuscleGroup.of(row.primaryMuscle(), row.deltRegion()).ifPresent(group -> {
                OffsetDateTime at = RecoveryEvaluation.trainedAt(row.performedOn(), row.recordedAt(), clock.getZone(), now);
                last.merge(group, at, (a, b) -> a.isAfter(b) ? a : b);
                if (at.isAfter(windowStart)) {
                    sets.merge(group, 1L, Long::sum);
                }
            });
        }
        Map<MuscleGroup, Recent> result = new EnumMap<>(MuscleGroup.class);
        last.forEach((group, at) -> result.put(group, new Recent(at, sets.getOrDefault(group, 0L))));
        return result;
    }
}
