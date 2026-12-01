package com.fitness.backend.analysis.domain;

/**
 * 그림 색 4단계 — 남은 피로(%)의 구간이다(「회복지도_설계서」 3장, 결정 기록 D-27). 화면은 %를 보여 주고, 색만 이 구간으로 칠한다.
 *
 * <p>피로는 잰 값이 아니라 기록(마지막 운동 시각)으로 짐작한 값이다.
 */
public enum RecoveryState {

    /** 피로 70% 이상 */
    HIGH("피로 많이 남음"),
    /** 피로 40~69% */
    MEDIUM("회복 중"),
    /** 피로 1~39% */
    LOW("거의 회복"),
    /** 피로 0% — 회복 시간이 지났거나 최근 기록이 없다 */
    RECOVERED("회복됨");

    private final String label;

    RecoveryState(String label) {
        this.label = label;
    }

    /** 화면 표기용 한국어 라벨({@code stateLabel}). */
    public String label() {
        return label;
    }
}
