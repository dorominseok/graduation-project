package com.fitness.backend.analysis.domain;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;

/**
 * 회복 상태 판정. DB·스프링에 의존하지 않는 순수 계산이다(「회복지도_설계서」 3장, 결정 기록 D-27).
 *
 * <p>그 부위를 마지막으로 운동한 시각이 피로 100%이고, {@code recoveryHours}(48시간) 동안 고르게 줄어 0%가 된다.
 * 피로가 {@code thresholdPct}(30%) 이상 남은 부위는 오늘의 루틴이 뺀다({@link #recovering}) — 회복 지도와 루틴이 같은
 * 함수를 써야 "지도는 회복됐다는데 루틴은 그 부위를 뺀다" 같은 어긋남이 생기지 않는다.
 *
 * <p>잰 값이 아니라 기록(시각)으로 짐작한 값이다. 운동량(세트 수·무게)은 아직 넣지 않는다 — 다시 볼 일로 남겼다.
 */
public final class RecoveryEvaluation {

    /**
     * 나중에 입력한 기록의 운동 시각. 저장 시각이 운동한 날 밖이면 실제로 언제 했는지 모르므로 그날 저녁 6시로 본다
     * (사람들이 가장 많이 운동하는 때).
     */
    static final LocalTime BACKFILL_TIME = LocalTime.of(18, 0);

    /** 자정을 넘겨 이어 한 운동도 그날 기록이다(LOG-39) — 다음 날 새벽 이 시각까지 저장된 세트는 그 자리에서 체크한 것으로 본다 */
    static final LocalTime NEXT_MORNING = LocalTime.of(6, 0);

    private RecoveryEvaluation() {
    }

    /**
     * 세트 하나의 운동 시각. 운동한 날(또는 다음 날 새벽 6시 전)에 저장했으면 그 자리에서 체크한 것이라 저장 시각을 쓰고,
     * 그 밖이면 나중에 입력한 것이라 그날 저녁 6시로 본다. 지금보다 뒤일 수는 없다.
     */
    public static OffsetDateTime trainedAt(LocalDate performedOn, OffsetDateTime recordedAt, ZoneId zone,
                                           OffsetDateTime now) {
        OffsetDateTime dayStart = performedOn.atStartOfDay(zone).toOffsetDateTime();
        OffsetDateTime liveUntil = performedOn.plusDays(1).atTime(NEXT_MORNING).atZone(zone).toOffsetDateTime();
        OffsetDateTime at = !recordedAt.isBefore(dayStart) && recordedAt.isBefore(liveUntil)
                ? recordedAt
                : performedOn.atTime(BACKFILL_TIME).atZone(zone).toOffsetDateTime();
        return at.isAfter(now) ? now : at;
    }

    /**
     * 지금 남은 피로(0~100, 반올림). 운동 직후 100이고 {@code recoveryHours}가 지나면 0이다.
     *
     * @param trainedAt 그 부위를 마지막으로 운동한 시각. 기록이 없으면 {@code null}(0)
     */
    public static int fatiguePct(OffsetDateTime trainedAt, OffsetDateTime now, int recoveryHours) {
        if (trainedAt == null || recoveryHours <= 0) {
            return 0;
        }
        long elapsed = Math.max(0, Duration.between(trainedAt, now).getSeconds());
        long total = recoveryHours * 3600L;
        if (elapsed >= total) {
            return 0;
        }
        // 0이 되는 것은 회복 시간이 다 지났을 때뿐이다 — 반올림으로 그 전에 0이 되면 "회복됨"이 너무 일찍 뜬다
        return (int) Math.max(1, Math.round(100.0 * (total - elapsed) / total));
    }

    /** 피로가 0이 되는 시각. 기록이 없으면 {@code null} */
    public static OffsetDateTime recoveredAt(OffsetDateTime trainedAt, int recoveryHours) {
        return trainedAt == null ? null : trainedAt.plusHours(Math.max(0, recoveryHours));
    }

    /** 피로가 {@code thresholdPct} 이상 남았는지 — 오늘의 루틴이 이 부위(와 그 묶음)를 뺀다 */
    public static boolean recovering(OffsetDateTime trainedAt, OffsetDateTime now, int recoveryHours, int thresholdPct) {
        return fatiguePct(trainedAt, now, recoveryHours) >= thresholdPct;
    }

    /**
     * 그림 색 4단계. 피로 70 이상 / 40 이상 / 0보다 큼 / 0.
     */
    public static RecoveryState stateOf(int fatiguePct) {
        if (fatiguePct >= 70) {
            return RecoveryState.HIGH;
        }
        if (fatiguePct >= 40) {
            return RecoveryState.MEDIUM;
        }
        return fatiguePct > 0 ? RecoveryState.LOW : RecoveryState.RECOVERED;
    }

    /** 마지막 운동일부터 오늘까지의 일수. 오늘 했으면 0. */
    public static long daysSince(LocalDate lastTrained, LocalDate today) {
        return ChronoUnit.DAYS.between(lastTrained, today);
    }
}
