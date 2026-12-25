package com.fitness.backend.analysis.repository;

import com.fitness.backend.exercise.domain.DeltRegion;
import com.fitness.backend.workout.domain.WorkoutSet;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * 최근 본세트 하나의 주동근과 날짜·회차·저장 시각. 회복 지도와 루틴이 부위별 마지막 운동 시각을 낸다(결정 기록 D-27).
 */
public record MuscleSetTime(String primaryMuscle, DeltRegion deltRegion, LocalDate performedOn, short roundNo,
                            OffsetDateTime recordedAt, UUID clientSetId) {

    /** 다른 앱에서 가져온 세트인지 — 저장 시각이 지어낸 값이다(D-32) */
    public boolean imported() {
        return WorkoutSet.isImported(clientSetId);
    }
}
