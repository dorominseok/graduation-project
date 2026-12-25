package com.fitness.backend.analysis.domain;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.stream.IntStream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 피로 %와 운동 시각(결정 기록 D-27·D-32). 회복 시간 48시간, 루틴 기준 30% — 기본값과 같다. */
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
    @DisplayName("피로가 30% 이상이면 루틴에서 쉰다 — 반올림해 재므로 33시간 50분 24초까지 30%, 1초 뒤 29%")
    void recoveringAtThreshold() {
        OffsetDateTime last30 = NOW.minusHours(33).minusMinutes(50).minusSeconds(24);
        assertEquals(30, RecoveryEvaluation.fatiguePct(last30, NOW, HOURS));
        assertTrue(RecoveryEvaluation.recovering(last30, NOW, HOURS, THRESHOLD));
        assertEquals(29, RecoveryEvaluation.fatiguePct(last30.minusSeconds(1), NOW, HOURS));
        assertFalse(RecoveryEvaluation.recovering(last30.minusSeconds(1), NOW, HOURS, THRESHOLD));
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

    private static final LocalDate DAY = LocalDate.of(2026, 11, 10);

    private static OffsetDateTime on(LocalDate date, int hour, int minute, int second) {
        return date.atTime(hour, minute, second).atZone(SEOUL).toOffsetDateTime();
    }

    /** 1초 간격으로 저장한 세트 {@code count}개 */
    private static List<OffsetDateTime> batch(OffsetDateTime first, int count) {
        return IntStream.range(0, count).mapToObj(first::plusSeconds).toList();
    }

    private static List<OffsetDateTime> imported(List<OffsetDateTime> recordedAts) {
        return RecoveryEvaluation.importedAt(DAY, recordedAts, SEOUL, NOW);
    }

    @Test
    @DisplayName("가져온 세트 — 정오부터 저장됐으면 그날 18시, 정오 전에 당겨 저장됐으면 가져온 시각(마지막 세트 1초 뒤)")
    void importedAtSixOrImportMoment() {
        assertEquals(List.of(), imported(List.of()));
        assertEquals(List.of(on(DAY, 18, 0, 0), on(DAY, 18, 0, 0)), imported(batch(on(DAY, 12, 0, 0), 2)));
        assertEquals(List.of(on(DAY, 18, 0, 0)), imported(batch(on(DAY.plusDays(1), 1, 0, 1), 1)),
                "자정 넘긴 직접 기록 뒤에 이어 붙은 세트도 18시");
        assertEquals(List.of(on(DAY, 9, 0, 0), on(DAY, 9, 0, 0)), imported(batch(on(DAY, 8, 59, 58), 2)));
    }

    @Test
    @DisplayName("정오·자정에 걸쳐 저장된 세트는 모두 같은 시각")
    void importedTogetherAcrossBoundary() {
        for (OffsetDateTime at : imported(batch(on(DAY, 11, 59, 57), 5))) {
            assertEquals(on(DAY, 12, 0, 2), at);
        }
        for (OffsetDateTime at : imported(batch(on(DAY.minusDays(1), 23, 59, 57), 5))) {
            assertEquals(on(DAY, 0, 0, 2), at);
        }
        assertEquals(List.of(on(DAY, 0, 0, 0)), imported(batch(on(DAY.minusDays(1), 23, 59, 59), 1)),
                "0시 정각에 가져오면 세트가 모두 전날에 저장된다");
        assertEquals(List.of(on(DAY, 18, 0, 0)), imported(batch(on(DAY.minusDays(1), 23, 59, 58), 1)),
                "그날이 되기 전에 저장됐으면 날짜를 옮긴 기록이다");
    }

    @Test
    @DisplayName("1분 넘게 벌어지면 따로 가져온 것 — 세지 않는 세트만큼 벌어진 것은 한 번에 가져온 것")
    void importedSeparately() {
        assertEquals(List.of(on(DAY, 9, 0, 0), on(DAY, 18, 0, 0)),
                imported(List.of(on(DAY, 8, 59, 59), on(DAY, 12, 0, 0))));
        assertEquals(List.of(on(DAY, 12, 0, 2), on(DAY, 12, 0, 2)),
                imported(List.of(on(DAY, 11, 59, 51), on(DAY, 12, 0, 1))));
    }

    @Test
    @DisplayName("날짜와 정오는 한국 시간으로 가른다 — 저장 시각이 UTC로 와도 같고, 지금보다 뒤일 수 없다")
    void importedUsesLocalTime() {
        // 한국 11-10 08:59:59 = UTC 11-09 23:59:59
        OffsetDateTime utc = on(DAY, 8, 59, 59).withOffsetSameInstant(ZoneOffset.UTC);
        assertEquals(DAY.minusDays(1), utc.toLocalDate());
        assertTrue(on(DAY, 9, 0, 0).isEqual(imported(List.of(utc)).get(0)));

        LocalDate today = NOW.toLocalDate();
        assertEquals(List.of(NOW), RecoveryEvaluation.importedAt(today, List.of(on(today, 12, 0, 0)), SEOUL, NOW));
        assertEquals(List.of(NOW), RecoveryEvaluation.importedAt(today, List.of(NOW), SEOUL, NOW),
                "직접 기록 뒤에 이어 붙어 저장 시각이 지금보다 뒤여도");
    }

    @Test
    @DisplayName("회복 시각 = 운동 시각 + 48시간")
    void recoveredAt() {
        assertEquals(NOW.plusHours(48), RecoveryEvaluation.recoveredAt(NOW, HOURS));
        assertNull(RecoveryEvaluation.recoveredAt(null, HOURS));
    }
}
