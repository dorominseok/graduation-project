package com.fitness.backend.workout;

import static org.assertj.core.api.Assertions.assertThat;

import com.fitness.backend.analysis.domain.ConfidenceLevel;
import com.fitness.backend.analysis.service.AnalysisService;
import com.fitness.backend.analysis.service.RecoveryService;
import com.fitness.backend.analysis.web.AnalysisDtos.MuscleVolumeResponse;
import com.fitness.backend.auth.service.AuthService;
import com.fitness.backend.group.service.GroupService;
import com.fitness.backend.notification.RecordingPushGateway;
import com.fitness.backend.notification.push.EcKeys;
import com.fitness.backend.notification.service.NotificationScheduler;
import com.fitness.backend.notification.service.NotificationSettingsService;
import com.fitness.backend.notification.web.NotificationDtos.Reminder;
import com.fitness.backend.notification.web.NotificationDtos.Summary;
import com.fitness.backend.notification.web.NotificationDtos.UpdateRequest;
import com.fitness.backend.routine.service.RoutineService;
import com.fitness.backend.routine.web.RoutineDtos.RoutineResponse;
import com.fitness.backend.workout.service.WorkoutService;
import com.fitness.backend.workout.web.WorkoutDtos.CreateSetRequest;
import com.fitness.backend.workout.web.WorkoutDtos.OpenDayRequest;
import java.math.BigDecimal;
import java.security.interfaces.ECPublicKey;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

/**
 * 기능마다 며칠 운동했다고 세는지(결정 기록 D-23·D-35·D-36). 같은 일주일을 넣어도 숫자가 다른 것이 맞다 — 기록을 보여
 * 주는 목록·달력·그룹은 GTG와 워밍업만 한 날도 세고, 리마인더는 GTG만 한 날만 빼고, 분석·루틴은 본세트를 한 날만 센다.
 * 한쪽에 맞춰 "고치면" 이 테스트가 깨진다. 분석의 날 수와 평균 기간은 {@code WorkingSetDaysTest}가 더 자세히 본다.
 *
 * <p>시계는 2026-11-22(일) 밤 9시로 고정한다. 알림은 보내는 대신 모은다. 시계가 달라 스프링 컨텍스트를 따로 띄우므로 DB 연결은
 * 조금만 잡는다 — 컨텍스트마다 기본 10개씩 잡고 끝까지 들고 있어, CI의 PostgreSQL 한도(100개)에 가까워진다.
 */
@SpringBootTest(properties = "spring.datasource.hikari.maximum-pool-size=3")
@Transactional
class WorkoutDayCountTest {

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);
    private static final LocalDate SUNDAY = MONDAY.plusDays(6);
    private static final int GTG = 0;

    @TestConfiguration
    static class Config {

        @Bean
        @Primary
        RecordingPushGateway recordingPushGateway() {
            return new RecordingPushGateway();
        }

        @Bean
        @Primary
        Clock fixedClock() {
            return Clock.fixed(ZonedDateTime.of(SUNDAY, LocalTime.of(21, 0), SEOUL).toInstant(), SEOUL);
        }
    }

    @Autowired WorkoutService workouts;
    @Autowired AnalysisService analysis;
    @Autowired RecoveryService recovery;
    @Autowired RoutineService routines;
    @Autowired GroupService groups;
    @Autowired NotificationScheduler scheduler;
    @Autowired NotificationSettingsService settings;
    @Autowired RecordingPushGateway gateway;
    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;

    private Long me;
    private long bench;
    private long squat;
    private long pullUp;

    @BeforeEach
    void setUp() {
        me = signUp();
        bench = builtinId("바벨 벤치프레스");
        squat = builtinId("바벨 스쿼트");
        pullUp = builtinId("풀업");
    }

    @Test
    @DisplayName("일반·GTG·두 회차·워밍업이 섞인 일주일 — 목록·달력·그룹 6일, 본세트를 한 날만 세는 분석은 3일")
    void sameWeekCountsDifferentlyOnPurpose() {
        mixedWeek();

        assertThat(historyDays()).as("홈의 이번 주 횟수").isEqualTo(6);
        assertThat(calendarDays()).as("달력").isEqualTo(6);
        assertThat(groupWeekDays()).as("그룹의 이번 주").isEqualTo(6);

        MuscleVolumeResponse volume = analysis.muscleVolume(me, null, SUNDAY);
        assertThat(volume.confidence().workoutDayCount()).as("GTG만 한 화·일과 워밍업만 한 토를 뺀다").isEqualTo(3);
        assertThat(volume.confidence().level()).isEqualTo(ConfidenceLevel.LOW);
        assertThat(volume.confidence().message())
                .isEqualTo("최근 4주 동안 본세트를 한 날이 3일뿐이라 판정이 정확하지 않을 수 있어요.");
        assertThat(volume.frequency().daysPerWeek()).isEqualTo(3);
        assertThat(volume.basisDays()).isEqualTo(7);
        assertThat(totalSets(volume)).as("워밍업·GTG를 뺀 세트 — 월 3, 수 3, 금 3+3").isEqualTo(12);
        assertThat(workingSetDays()).as("DB에서 센 본세트를 한 날").isEqualTo(3);

        assertThat(routines.createToday(me).routine().lowConfidence()).as("루틴도 3일로 본다").isTrue();
    }

    @Test
    @DisplayName("같은 일주일의 리마인더 — 일반 운동이 없는 화(GTG)·목(쉼)·일(GTG)에만 보낸다. 워밍업만 한 토에는 보내지 않는다")
    void remindersOnDaysWithoutNormalSets() {
        mixedWeek();
        String device = subscribeDaily(LocalTime.of(21, 0));

        List<DayOfWeek> reminded = Arrays.stream(DayOfWeek.values())
                .filter(day -> {
                    int before = gateway.to(device).size();
                    scheduler.runAt(MONDAY.with(day).atTime(21, 0));
                    return gateway.to(device).size() > before;
                })
                .toList();
        assertThat(reminded).containsExactly(DayOfWeek.TUESDAY, DayOfWeek.THURSDAY, DayOfWeek.SUNDAY);
    }

    @Test
    @DisplayName("GTG만 7일 — 기록은 7일이고 분석할 것은 없다. 루틴은 기록이 없다고 하지 않고 분석할 기록이 없다고 말한다")
    void gtgOnlyWeek() {
        for (int day = 0; day < 7; day++) {
            sets(MONDAY.plusDays(day), pullUp, GTG, false, 3);
        }

        assertThat(historyDays()).isEqualTo(7);
        assertThat(groupWeekDays()).isEqualTo(7);
        MuscleVolumeResponse volume = analysis.muscleVolume(me, null, SUNDAY);
        assertThat(volume.confidence().workoutDayCount()).isZero();
        assertThat(totalSets(volume)).isZero();
        assertNothingToRecover();
        assertThat(routines.createToday(me).routine().reason())
                .startsWith("아직 분석할 기록이 없어서 큰 근육부터 시작해요.");
    }

    @Test
    @DisplayName("워밍업만 엿새 — 기록은 6일이고 분석할 것은 없다. 신뢰도 기준(6일)을 넘지 않고, 루틴도 참고용이라고 알린다")
    void warmupOnlyDays() {
        for (int day = 0; day < 6; day++) {
            sets(MONDAY.plusDays(day), bench, 1, true, 2);
        }

        assertThat(historyDays()).isEqualTo(6);
        assertThat(groupWeekDays()).isEqualTo(6);
        MuscleVolumeResponse volume = analysis.muscleVolume(me, null, SUNDAY);
        assertThat(volume.confidence().workoutDayCount()).isZero();
        assertThat(volume.confidence().level()).isEqualTo(ConfidenceLevel.LOW);
        assertThat(volume.frequency().known()).as("주 6일 하는 사람으로 보지 않는다").isFalse();
        assertThat(totalSets(volume)).isZero();
        assertNothingToRecover();
        RoutineResponse routine = routines.createToday(me).routine();
        assertThat(routine.reason()).startsWith("아직 분석할 기록이 없어서 큰 근육부터 시작해요.");
        assertThat(routine.lowConfidence()).isTrue();
    }

    @Test
    @DisplayName("월~금 본세트에 토요일 워밍업만 4주 — 주 6일이 아니라 5일이고, 루틴의 부위·세트가 토요일을 쉰 사람과 같다")
    void saturdayWarmupsDoNotThinOutTheRoutine() {
        weekdaysForFourWeeks();
        MuscleVolumeResponse rested = analysis.muscleVolume(me, null, SUNDAY);
        List<String> restedRoutine = slots(routines.createToday(me).routine());

        me = signUp();
        weekdaysForFourWeeks();
        for (int week = 0; week < 4; week++) {
            sets(MONDAY.minusWeeks(week).plusDays(5), bench, 1, true, 2);
        }

        MuscleVolumeResponse warmedUp = analysis.muscleVolume(me, null, SUNDAY);
        assertThat(warmedUp.frequency().daysPerWeek()).isEqualTo(5);
        assertThat(warmedUp).isEqualTo(rested);
        assertThat(slots(routines.createToday(me).routine())).isEqualTo(restedRoutine);
        assertThat(historyDays()).as("기록은 토요일까지 6일").isEqualTo(6);
    }

    @Test
    @DisplayName("리마인더의 기본 요일은 그대로다 — 토요일마다 워밍업만 하면 토요일이 들어가고, 일요일마다 GTG만 하면 빠진다")
    void suggestedDaysStillCountWarmupOnlyDays() {
        for (int week = 0; week < 2; week++) {
            sets(MONDAY.minusWeeks(week).plusDays(1), bench, 1, false, 1);
            sets(MONDAY.minusWeeks(week).plusDays(5), bench, 1, true, 1);
            sets(SUNDAY.minusWeeks(week), pullUp, GTG, false, 1);
        }

        assertThat(settings.get(me).reminder().days()).containsExactly(DayOfWeek.TUESDAY, DayOfWeek.SATURDAY);
    }

    @Test
    @DisplayName("신뢰도 기준 6일 — 두 회차인 날은 하루, GTG만·워밍업만 한 날은 더해도 5일 그대로, 본세트가 하루 더 있으면 넘는다")
    void confidenceThreshold() {
        for (int day = 0; day < 5; day++) {
            sets(MONDAY.plusDays(day), bench, 1, false, 1);
        }
        sets(MONDAY, squat, 2, false, 1);
        sets(MONDAY.plusDays(5), pullUp, GTG, false, 3);
        sets(SUNDAY, squat, 1, true, 2);

        MuscleVolumeResponse below = analysis.muscleVolume(me, null, SUNDAY);
        assertThat(below.confidence().workoutDayCount()).isEqualTo(5);
        assertThat(below.confidence().threshold()).isEqualTo(6);
        assertThat(below.confidence().level()).isEqualTo(ConfidenceLevel.LOW);
        assertThat(below.confidence().message()).contains("본세트를 한 날이 5일뿐이라");

        sets(SUNDAY, bench, 1, false, 1);

        MuscleVolumeResponse reached = analysis.muscleVolume(me, null, SUNDAY);
        assertThat(reached.confidence().workoutDayCount()).isEqualTo(6);
        assertThat(reached.confidence().level()).isEqualTo(ConfidenceLevel.NORMAL);
        assertThat(reached.confidence().message()).isNull();
    }

    // ── 도우미

    private Long signUp() {
        return auth.signUp("d" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "hunter2hunter2", "민석")
                .user().getId();
    }

    /** 월~금마다 벤치·스쿼트를 번갈아 4주 */
    private void weekdaysForFourWeeks() {
        for (int week = 0; week < 4; week++) {
            for (int day = 0; day < 5; day++) {
                sets(MONDAY.minusWeeks(week).plusDays(day), day % 2 == 0 ? bench : squat, 1, false, 3);
            }
        }
    }

    private static List<String> slots(RoutineResponse routine) {
        return routine.items().stream().map(item -> item.muscleLabel() + " " + item.plannedSets()).toList();
    }

    /** 월 1회차 · 화 GTG · 수 1회차와 GTG · 목 세트 없이 열기만 · 금 1·2회차 · 토 워밍업만 · 일 GTG */
    private void mixedWeek() {
        sets(MONDAY, bench, 1, false, 3);
        sets(MONDAY.plusDays(1), pullUp, GTG, false, 3);
        sets(MONDAY.plusDays(2), pullUp, GTG, false, 2);
        sets(MONDAY.plusDays(2), squat, 1, false, 3);
        workouts.openDay(me, new OpenDayRequest(MONDAY.plusDays(3)));
        sets(MONDAY.plusDays(4), bench, 1, false, 3);
        sets(MONDAY.plusDays(4), squat, 2, false, 3);
        sets(MONDAY.plusDays(5), bench, 1, true, 2);
        sets(SUNDAY, pullUp, GTG, false, 3);
    }

    private void sets(LocalDate day, long exerciseId, int round, boolean warmup, int count) {
        Long session = workouts.openDay(me, new OpenDayRequest(day)).session().id();
        BigDecimal weight = exerciseId == pullUp ? null : BigDecimal.valueOf(60);
        for (int i = 0; i < count; i++) {
            workouts.addSet(me, session,
                    new CreateSetRequest(UUID.randomUUID(), exerciseId, weight, 5, null, warmup, null, round, null,
                            null, null));
        }
    }

    private long historyDays() {
        return workouts.history(me, MONDAY, SUNDAY, null, PageRequest.of(0, 7)).getTotalElements();
    }

    private int calendarDays() {
        return workouts.calendar(me, MONDAY.getYear(), MONDAY.getMonthValue()).days().size();
    }

    private int groupWeekDays() {
        Long group = groups.create(me, "새벽 헬스").id();
        return groups.detail(me, group).members().get(0).week().dayCount();
    }

    private int workingSetDays() {
        return jdbc.queryForObject("""
                select count(distinct s.id) from workout_sessions s join workout_sets w on w.session_id = s.id
                 where s.user_id = ? and w.round_no <> 0 and not w.is_warmup""", Integer.class, me);
    }

    private static long totalSets(MuscleVolumeResponse volume) {
        return volume.tiers().stream().mapToLong(tier -> tier.totalSets()).sum();
    }

    private void assertNothingToRecover() {
        assertThat(recovery.recovery(me).muscles()).isNotEmpty().allSatisfy(muscle -> {
            assertThat(muscle.lastTrainedOn()).isNull();
            assertThat(muscle.trainedAt()).isNull();
        });
    }

    /** 기기 하나를 등록하고 매일 그 시각의 리마인더를 켠다. 푸시 주소를 돌려준다 */
    private String subscribeDaily(LocalTime time) {
        String endpoint = "https://fcm.googleapis.com/fcm/send/" + UUID.randomUUID();
        settings.subscribe(me, endpoint, EcKeys.toBase64Url(EcKeys.encode((ECPublicKey) EcKeys.generate().getPublic())),
                EcKeys.toBase64Url(UUID.randomUUID().toString().substring(0, 16).getBytes()));
        settings.update(me, new UpdateRequest(new Reminder(true, List.of(DayOfWeek.values()), time),
                new Summary(false, DayOfWeek.SUNDAY, LocalTime.of(20, 0)), true, true));
        return endpoint;
    }

    private long builtinId(String nameKo) {
        return jdbc.queryForObject("select id from exercises where owner_id is null and name_ko = ?", Long.class, nameKo);
    }
}
