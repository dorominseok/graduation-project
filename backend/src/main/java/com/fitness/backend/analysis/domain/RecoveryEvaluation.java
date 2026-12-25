package com.fitness.backend.analysis.domain;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

/**
 * 회복 상태 판정. DB·스프링에 의존하지 않는 순수 계산이다(「회복지도_설계서」 3장, 결정 기록 D-27·D-32).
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

    /**
     * 가져온 세트의 저장 시각이 이만큼 넘게 벌어지면 따로 가져온 것으로 본다. 한 번에 가져온 세트는 1초 간격이고, 세지 않는
     * 세트(워밍업)·지운 세트·이미 있어 건너뛴 세트만큼 벌어질 수 있어 넉넉히 둔다.
     */
    static final Duration SAME_IMPORT_GAP = Duration.ofMinutes(1);

    private RecoveryEvaluation() {
    }

    /**
     * 직접 기록한 세트 하나의 운동 시각. 가져온 세트는 {@link #importedAt}으로 정한다.
     *
     * <p>운동한 날(또는 다음 날 새벽 6시 전)에 저장했으면 그 자리에서 체크한 것이라 저장 시각을 쓰고, 그 밖이면 나중에
     * 입력한 것이라 그날 저녁 6시로 본다.
     *
     * <p>언제 보느냐에 따라 달라지지 않는다. 그래서 오늘 것이면 아직 오지 않은 시각일 수 있다(어제 기록의 날짜를 오늘로
     * 옮겼을 때) — 그때까지 피로는 100이다({@link #fatiguePct}). 지금으로 자르면 볼 때마다 값이 바뀌어, 받아 둔 시각으로
     * 계산하는 화면과 새로 받은 화면이 어긋난다(D-32).
     */
    public static OffsetDateTime trainedAt(LocalDate performedOn, OffsetDateTime recordedAt, ZoneId zone) {
        OffsetDateTime dayStart = performedOn.atStartOfDay(zone).toOffsetDateTime();
        OffsetDateTime liveUntil = performedOn.plusDays(1).atTime(NEXT_MORNING).atZone(zone).toOffsetDateTime();
        return !recordedAt.isBefore(dayStart) && recordedAt.isBefore(liveUntil)
                ? recordedAt
                : backfillTime(performedOn, zone);
    }

    /**
     * 가져온 세트들의 운동 시각(결정 기록 D-32). 저장 시각은 지어낸 값이라(그날 정오부터 1초씩, {@code ImportedSetTimes})
     * 그대로 쓰지 않고, 언제 한 운동인지 모르니 나중에 입력한 기록처럼 그날 저녁 6시로 본다.
     *
     * <p>예외는 그날 오전에 가져온 세트다. 그때는 정오가 아직 안 와서 마지막 세트가 가져온 시각 1초 전이 되도록 당겨
     * 저장하므로 가져온 시각을 되찾을 수 있고, 운동은 그 전에 끝났다. 저녁 6시로 보면 저녁까지 피로가 100%에 멈춰 있다.
     *
     * <p>세트마다 따로 정하지 않는다 — 정오나 자정 직후에 가져오면 한 일지의 세트가 그 시각에 걸쳐 저장돼, 같은 운동인데 부위마다
     * 운동 시각이 6시간 넘게 갈린다. 한 번에 가져온 세트는 모두 같은 시각이다.
     *
     * <p>{@link #trainedAt}처럼 언제 보느냐와 상관없다 — 오늘 낮에 가져온 일지는 18시 전에도 18시다.
     *
     * @param recordedAts 한 날짜, 한 회차의 가져온 세트의 저장 시각. 이른 순서
     * @return 세트마다의 운동 시각. 받은 순서와 같다
     */
    public static List<OffsetDateTime> importedAt(LocalDate performedOn, List<OffsetDateTime> recordedAts,
                                                  ZoneId zone) {
        List<OffsetDateTime> result = new ArrayList<>(recordedAts.size());
        int from = 0;
        for (int i = 1; i <= recordedAts.size(); i++) {
            boolean ends = i == recordedAts.size()
                    || Duration.between(recordedAts.get(i - 1), recordedAts.get(i)).compareTo(SAME_IMPORT_GAP) > 0;
            if (ends) {
                OffsetDateTime at = importedTogether(performedOn, recordedAts.get(from), recordedAts.get(i - 1), zone);
                for (; from < i; from++) {
                    result.add(at);
                }
            }
        }
        return result;
    }

    /** 한 번에 가져온 세트들의 운동 시각 */
    private static OffsetDateTime importedTogether(LocalDate performedOn, OffsetDateTime first, OffsetDateTime last,
                                                   ZoneId zone) {
        OffsetDateTime dayStart = performedOn.atStartOfDay(zone).toOffsetDateTime();
        OffsetDateTime noon = performedOn.atTime(LocalTime.NOON).atZone(zone).toOffsetDateTime();
        // 정오보다 앞에서 시작하면 당겨 저장한 것이고, 마지막 세트 1초 뒤가 가져온 시각이다. 그 시각이 그날보다 앞이면
        // 기록의 날짜를 옮긴 것이라 운동한 때와 상관없다
        OffsetDateTime importedAt = last.plusSeconds(1);
        return first.isBefore(noon) && !importedAt.isBefore(dayStart) ? importedAt : backfillTime(performedOn, zone);
    }

    private static OffsetDateTime backfillTime(LocalDate performedOn, ZoneId zone) {
        return performedOn.atTime(BACKFILL_TIME).atZone(zone).toOffsetDateTime();
    }

    /**
     * 지금 남은 피로(0~100, 반올림). 운동 직후 100이고 {@code recoveryHours}가 지나면 0이다.
     *
     * @param trainedAt 그 부위를 마지막으로 운동한 시각. 기록이 없으면 {@code null}(0), 아직 오지 않은 시각이면 100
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
