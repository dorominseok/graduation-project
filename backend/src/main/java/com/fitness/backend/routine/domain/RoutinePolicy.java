package com.fitness.backend.routine.domain;

import java.math.BigDecimal;

/**
 * 루틴 생성 규칙의 수치. 초기값이고, 실험과 실사용으로 조정한다.
 *
 * @param targetWeeklySets   부위당 주 목표. 최적 하한
 * @param perMuscleMinSets   부위당 한 번에 최소
 * @param perMuscleMaxSets   부위당 한 번에 최대
 * @param dailyMinSets       하루 총량 하한. 못 미치면 담은 부위의 세트를 올린다
 * @param dailyMaxSets       하루 총량 상한
 * @param recoveryHours      마지막으로 운동한 시각부터 피로가 100% → 0%로 주는 시간(결정 기록 D-27)
 * @param recoveryThresholdPct 피로가 이만큼(%) 남은 부위와 그 묶음은 뺀다. 회복 지도와 같은 기준이다
 * @param defaultDaysPerWeek 주당 운동 일수를 모를 때. 막 시작한 사람은 의욕이 커서 넉넉히 잡는다
 * @param minKnownDays       본세트를 한 날이 이보다 적으면 주당 일수를 모른다고 본다
 * @param optimalThrough     과다 경계. 루틴을 해도 이 값을 넘지 않아야 한다(R2)
 */
public record RoutinePolicy(int targetWeeklySets,
                            int perMuscleMinSets,
                            int perMuscleMaxSets,
                            int dailyMinSets,
                            int dailyMaxSets,
                            int recoveryHours,
                            int recoveryThresholdPct,
                            int defaultDaysPerWeek,
                            int minKnownDays,
                            BigDecimal optimalThrough) {

    public static final RoutinePolicy DEFAULT =
            new RoutinePolicy(10, 3, 6, 12, 18, 48, 30, 5, 3, BigDecimal.valueOf(20));

    public RoutinePolicy {
        if (perMuscleMinSets < 1 || perMuscleMaxSets < perMuscleMinSets) {
            throw new IllegalArgumentException("부위당 세트 범위가 올바르지 않다");
        }
        if (dailyMinSets < 1 || dailyMaxSets < dailyMinSets) {
            throw new IllegalArgumentException("하루 총량 범위가 올바르지 않다");
        }
        if (targetWeeklySets < 1 || recoveryHours < 0 || recoveryThresholdPct < 1 || recoveryThresholdPct > 100
                || defaultDaysPerWeek < 1 || minKnownDays < 0) {
            throw new IllegalArgumentException("루틴 규칙 값이 올바르지 않다");
        }
    }
}
