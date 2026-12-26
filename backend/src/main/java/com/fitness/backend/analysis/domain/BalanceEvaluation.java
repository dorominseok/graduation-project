package com.fitness.backend.analysis.domain;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 밀기/당기기·상하체 균형 판정 결과.
 *
 * @param verdict          판정
 * @param ratio            큰 쪽 ÷ 작은 쪽을 소수 2자리로 반올림한 <b>표시용</b> 값. 작은 쪽이 0이면 {@code null}.
 *                         판정은 반올림하기 전 값으로 하므로 이 값으로 {@code verdict}를 다시 계산하면 안 된다 —
 *                         기준을 아주 조금 넘으면 {@code 2.00}이면서 불균형이다
 * @param smallerSideZero  작은 쪽이 0이면 {@code true} — 화면은 "비율 계산 불가"로 표기한다
 */
public record BalanceEvaluation(BalanceVerdict verdict, BigDecimal ratio, boolean smallerSideZero) {

    /** 균형 판정 임계. 기본 2.0배 — 실측상 일반인의 밀기:당기기가 약 1.5:1이라 1:1을 기준 삼으면 정상인 다수를 오판한다(분석 4.2). */
    public static final BigDecimal DEFAULT_RATIO_THRESHOLD = BigDecimal.valueOf(2.0);

    /**
     * 부위 수를 맞춘 두 쪽의 세트로 균형을 판정한다. 비율만 보므로 단위는 상관없지만, <b>반올림하지 않은 값</b>을
     * 넘겨야 한다(결정 기록 D-37).
     *
     * <pre>
     *   양쪽 다 0        → INSUFFICIENT_DATA (ratio null)
     *   한쪽만 0         → IMBALANCED, ratio null, smallerSideZero true
     *   비율 ≤ 임계      → BALANCED
     *   비율 &gt; 임계      → IMBALANCED
     * </pre>
     */
    public static BalanceEvaluation of(BigDecimal left, BigDecimal right, BigDecimal ratioThreshold) {
        if (left == null || right == null) {
            throw new IllegalArgumentException("양쪽 세트 수는 null일 수 없다");
        }
        if (left.signum() < 0 || right.signum() < 0) {
            throw new IllegalArgumentException("세트 수는 음수일 수 없다: %s / %s".formatted(left, right));
        }
        if (ratioThreshold == null || ratioThreshold.signum() <= 0) {
            throw new IllegalArgumentException("비율 임계는 양수여야 한다: " + ratioThreshold);
        }

        BigDecimal bigger = left.max(right);
        BigDecimal smaller = left.min(right);

        if (bigger.signum() == 0) {
            // 양쪽 다 0 — 기록이 없는 것이지 균형이 잡힌 것이 아니다.
            return new BalanceEvaluation(BalanceVerdict.INSUFFICIENT_DATA, null, false);
        }
        if (smaller.signum() == 0) {
            // 한쪽이 0이면 비율이 무한대라 수치를 낼 수 없다. 다만 불균형인 것은 분명하다.
            return new BalanceEvaluation(BalanceVerdict.IMBALANCED, null, true);
        }

        BigDecimal ratio = bigger.divide(smaller, 2, RoundingMode.HALF_UP);
        // 나누지 않고 곱해서 견준다. 반올림한 비율로 견주면 2.00495배가 2.00배로 읽혀 정상이 된다
        BalanceVerdict verdict = bigger.compareTo(smaller.multiply(ratioThreshold)) > 0
                ? BalanceVerdict.IMBALANCED
                : BalanceVerdict.BALANCED;
        return new BalanceEvaluation(verdict, ratio, false);
    }
}
