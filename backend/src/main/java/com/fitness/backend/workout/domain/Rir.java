package com.fitness.backend.workout.domain;

import com.fitness.backend.exercise.domain.MeasureType;

/**
 * RIR(Reps In Reserve) — 그 세트에서 몇 번 더 할 수 있었는지(결정 기록 D-44).
 *
 * <p>적어 둔 값과 세트에 실제로 적용되는 값은 다르다. 적용되는 값을 정하는 규칙은 여기에만 둔다 — 쓰는 곳마다 따로 가리면
 * 같은 세트를 두고 답이 달라진다.
 */
public final class Rir {

    /** 적을 수 있는 가장 큰 값. "4회 이상"이라는 뜻이다. DB 제약(V27)과 같다 */
    public static final int MAX = 4;

    private static final Short AT_FAILURE = 0;

    private Rir() {
    }

    /**
     * RIR을 두는 세트인지. 횟수로 재는 종목만이고, 한계까지 하지 않는 GTG는 뺀다.
     *
     * @param measureType 종목을 찾지 못했으면 {@code null} — 그때는 두지 않는다
     */
    public static boolean accepts(MeasureType measureType, short round) {
        return measureType != null && measureType.requiresReps() && round != WorkoutSet.GTG_ROUND;
    }

    /**
     * 세트에 적용되는 RIR. 모르면 {@code null}이다 — 0으로도, 어떤 기본값으로도 바꾸지 않는다.
     *
     * @param targetReps 실패 세트의 목표 횟수. 있으면 실패 세트다
     * @param toFailure  실패 세트에 0을 저절로 적용하는지. false인 실패 세트는 정말 한계까지 했는지 모르는 것이라 {@code null}이다
     * @param manualRir  직접 적은 값. 일반 세트에만 적용된다
     */
    public static Short effective(MeasureType measureType, short round, boolean warmup, Short targetReps,
                                  boolean toFailure, Short manualRir) {
        if (!accepts(measureType, round) || warmup) {
            return null;
        }
        if (targetReps != null) {
            return toFailure ? AT_FAILURE : null;
        }
        return manualRir;
    }
}
