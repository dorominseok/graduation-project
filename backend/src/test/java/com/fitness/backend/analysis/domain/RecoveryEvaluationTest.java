package com.fitness.backend.analysis.domain;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 피로 %와 운동 시각(결정 기록 D-27). 회복 시간 48시간, 루틴 기준 30% — 기본값과 같다. */
class RecoveryEvaluationTest {

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final int HOURS = 48;
    private static final int THRESHOLD = 30;
    /** 지금 — 2026-11-12 09:00 */
    private static final OffsetDateTime NOW = LocalDate.of(2026, 11, 12).atTime(9, 0).atZone(SEOUL).toOffsetDateTime();

    private static int pct(double hoursAgo) {
        return RecoveryEvaluation.fatiguePct(NOW.minusSeconds((long) (hoursAgo * 3600)), NOW, HOURS);
    }

    @Test
    @DisplayName("운동 직후 100%, 48시간 동안 고르게 줄어 0% — 0은 48시간이 다 지났을 때만")
    void fatigueDecaysLinearly() {
        assertEquals(100, pct(0));
        assertEquals(75, pct(12));
        assertEquals(50, pct(24));
        assertEquals(25, pct(36));
        assertEquals(1, pct(47.9), "반올림해도 다 지나기 전에는 0이 아니다");
        assertEquals(0, pct(48));
        assertEquals(0, pct(100));
        assertEquals(0, RecoveryEvaluation.fatiguePct(null, NOW, HOURS), "기록이 없으면 0");
        assertEquals(0, RecoveryEvaluation.fatiguePct(NOW, NOW, 0), "회복 시간이 0이면 0");
    }

    @Test
    @DisplayName("피로가 30% 이상이면 루틴에서 쉰다 — 33.6시간 전까지")
    void recoveringAtThreshold() {
        assertTrue(RecoveryEvaluation.recovering(NOW.minusHours(33), NOW, HOURS, THRESHOLD));
        assertFalse(RecoveryEvaluation.recovering(NOW.minusHours(34), NOW, HOURS, THRESHOLD));
        assertFalse(RecoveryEvaluation.recovering(null, NOW, HOURS, THRESHOLD));
    }

    @Test
    @DisplayName("색 구간 — 70 이상, 40 이상, 0보다 큼, 0")
    void stateBands() {
        assertEquals(RecoveryState.HIGH, RecoveryEvaluation.stateOf(70));
        assertEquals(RecoveryState.MEDIUM, RecoveryEvaluation.stateOf(69));
        assertEquals(RecoveryState.MEDIUM, RecoveryEvaluation.stateOf(40));
        assertEquals(RecoveryState.LOW, RecoveryEvaluation.stateOf(39));
        assertEquals(RecoveryState.LOW, RecoveryEvaluation.stateOf(1));
        assertEquals(RecoveryState.RECOVERED, RecoveryEvaluation.stateOf(0));
    }

    @Test
    @DisplayName("운동 시각 — 그날(또는 다음 날 새벽 6시 전)에 저장했으면 저장 시각, 나중에 입력했으면 그날 18시")
    void trainedAtLiveOrBackfill() {
        LocalDate day = LocalDate.of(2026, 11, 10);
        OffsetDateTime evening = day.atTime(20, 30).atZone(SEOUL).toOffsetDateTime();
        assertEquals(evening, RecoveryEvaluation.trainedAt(day, evening, SEOUL, NOW), "그 자리에서 체크");

        OffsetDateTime pastMidnight = day.plusDays(1).atTime(0, 40).atZone(SEOUL).toOffsetDateTime();
        assertEquals(pastMidnight, RecoveryEvaluation.trainedAt(day, pastMidnight, SEOUL, NOW), "자정을 넘겨 이어 한 운동");

        OffsetDateTime later = day.plusDays(1).atTime(13, 0).atZone(SEOUL).toOffsetDateTime();
        assertEquals(day.atTime(18, 0).atZone(SEOUL).toOffsetDateTime(),
                RecoveryEvaluation.trainedAt(day, later, SEOUL, NOW), "다음 날 낮에 입력한 기록은 그날 18시");

        LocalDate today = NOW.toLocalDate();
        OffsetDateTime earlier = today.minusDays(5).atTime(9, 0).atZone(SEOUL).toOffsetDateTime();
        assertEquals(NOW, RecoveryEvaluation.trainedAt(today, earlier, SEOUL, NOW),
                "오늘 날짜로 미리 넣은 기록(18시)은 지금보다 뒤일 수 없다");
    }

    @Test
    @DisplayName("회복 시각 = 운동 시각 + 48시간")
    void recoveredAt() {
        assertEquals(NOW.plusHours(48), RecoveryEvaluation.recoveredAt(NOW, HOURS));
        assertNull(RecoveryEvaluation.recoveredAt(null, HOURS));
    }
}
