package com.fitness.backend.analysis.service;

import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.domain.RecoveryEvaluation;
import com.fitness.backend.analysis.repository.MuscleSetTime;
import com.fitness.backend.analysis.repository.MuscleVolumeRepository;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * 부위별 마지막 운동 시각과 최근 세트 수(결정 기록 D-27). 회복 지도({@link RecoveryService})와 오늘의 루틴이 같이 쓴다 —
 * 둘이 따로 세면 "지도는 피로 20%라는데 루틴은 뺀다"가 생긴다.
 *
 * <p>세트 조건은 분석과 같다 — 본세트만, GTG 제외, 종목의 주동근 하나로 센다. 가져온 세트는 저장 시각이 지어낸 값이라 회차마다
 * 모아 따로 정한다(D-32).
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
     * @param trainedAt  마지막으로 운동한 시각({@link RecoveryEvaluation#trainedAt}, 가져온 세트는
     *                   {@link RecoveryEvaluation#importedAt}). 언제 물어도 같고, 오늘 18시로 본 것이면 아직 오지 않은
     *                   시각일 수 있다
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
        for (TimedSet set : timed(volumeRepository.recentSetTimes(userId, from, to))) {
            MuscleGroup.of(set.row().primaryMuscle(), set.row().deltRegion()).ifPresent(group -> {
                last.merge(group, set.at(), (a, b) -> a.isAfter(b) ? a : b);
                if (set.at().isAfter(windowStart)) {
                    sets.merge(group, 1L, Long::sum);
                }
            });
        }
        Map<MuscleGroup, Recent> result = new EnumMap<>(MuscleGroup.class);
        last.forEach((group, at) -> result.put(group, new Recent(at, sets.getOrDefault(group, 0L))));
        return result;
    }

    /** 세트와 그 운동 시각 */
    private record TimedSet(MuscleSetTime row, OffsetDateTime at) {
    }

    /** 가져온 세트를 묶는 단위 — 하루의 한 회차. 하루 기록은 하나라 날짜면 된다 */
    private record DayRound(LocalDate performedOn, short roundNo) {
    }

    /** 세트마다 운동 시각을 붙인다. {@code rows}는 저장 시각 순서다 */
    private List<TimedSet> timed(List<MuscleSetTime> rows) {
        List<TimedSet> result = new ArrayList<>(rows.size());
        Map<DayRound, List<MuscleSetTime>> imported = new LinkedHashMap<>();
        for (MuscleSetTime row : rows) {
            if (row.imported()) {
                imported.computeIfAbsent(new DayRound(row.performedOn(), row.roundNo()), key -> new ArrayList<>())
                        .add(row);
            } else {
                result.add(new TimedSet(row,
                        RecoveryEvaluation.trainedAt(row.performedOn(), row.recordedAt(), clock.getZone())));
            }
        }
        imported.forEach((round, sets) -> {
            List<OffsetDateTime> at = RecoveryEvaluation.importedAt(round.performedOn(),
                    sets.stream().map(MuscleSetTime::recordedAt).toList(), clock.getZone());
            for (int i = 0; i < sets.size(); i++) {
                result.add(new TimedSet(sets.get(i), at.get(i)));
            }
        });
        return result;
    }
}
