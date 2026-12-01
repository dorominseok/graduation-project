package com.fitness.backend.analysis.repository;

import com.fitness.backend.exercise.domain.DeltRegion;
import java.time.LocalDate;
import java.time.OffsetDateTime;

/**
 * 최근 본세트 하나의 주동근과 날짜·저장 시각. 회복 지도와 루틴이 부위별 마지막 운동 시각을 낸다(결정 기록 D-27).
 */
public record MuscleSetTime(String primaryMuscle, DeltRegion deltRegion, LocalDate performedOn,
                            OffsetDateTime recordedAt) {
}
