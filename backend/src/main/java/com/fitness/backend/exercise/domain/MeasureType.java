package com.fitness.backend.exercise.domain;

/**
 * 측정 유형. 세트에 무엇을 입력받을지 정한다.
 *
 * <p>추정 1RM 대상은 {@link #WEIGHT_REPS} 하나뿐이다 — 나머지는 중량이 없거나
 * (맨몸·시간) 추가 중량이라 Epley 공식의 전제가 서지 않는다.
 */
public enum MeasureType {
    /** 중량 + 횟수. 벤치프레스·스쿼트. 1RM 산출 대상 */
    WEIGHT_REPS,
    /** 횟수만. 푸시업·크런치 */
    BODYWEIGHT_REPS,
    /** 추가 중량 + 횟수. 중량 딥스 */
    WEIGHTED_BODYWEIGHT,
    /**
     * 보조 무게 + 횟수. 어시스트 풀업·딥스 머신(V25, 결정 기록 D-26). 무게 칸이 보조 무게라 실제로 드는 무게는 몸무게 − 보조
     * 무게다. 보조 무게는 비워도 된다(다른 앱에서 가져온 횟수만 있는 기록)
     */
    ASSISTED_BODYWEIGHT,
    /** 시간만. 플랭크 */
    TIME;

    /** 추정 1RM을 낼 수 있는 유형인지. */
    public boolean supportsOneRm() {
        return this == WEIGHT_REPS;
    }

    /**
     * 세트 저장에 중량이 필요한 유형인지.
     *
     * <p>{@link #WEIGHTED_BODYWEIGHT}의 중량은 몸무게가 아니라 <b>추가로 매단 무게</b>다.
     */
    public boolean requiresWeight() {
        return this == WEIGHT_REPS || this == WEIGHTED_BODYWEIGHT;
    }

    /** 무게 칸을 받는 유형인지 — 중량, 추가 중량, 보조 무게. 이 밖의 유형에 온 무게는 버린다 */
    public boolean acceptsWeight() {
        return this == WEIGHT_REPS || this == WEIGHTED_BODYWEIGHT || this == ASSISTED_BODYWEIGHT;
    }

    /** 몸무게가 무게에 들어가는 유형인지 — 맨몸, 중량 맨몸(몸무게 + 추가), 어시스트(몸무게 − 보조). 세트에 그때 몸무게를 둔다 */
    public boolean usesBodyWeight() {
        return this == BODYWEIGHT_REPS || this == WEIGHTED_BODYWEIGHT || this == ASSISTED_BODYWEIGHT;
    }

    /** 세트 저장에 횟수가 필요한 유형인지. */
    public boolean requiresReps() {
        return this != TIME;
    }

    /** 세트 저장에 지속 시간이 필요한 유형인지. */
    public boolean requiresDuration() {
        return this == TIME;
    }
}
