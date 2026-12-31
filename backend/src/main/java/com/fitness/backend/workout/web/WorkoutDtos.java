package com.fitness.backend.workout.web;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fitness.backend.exercise.domain.MeasureType;
import com.fitness.backend.workout.domain.WorkoutSession;
import com.fitness.backend.workout.domain.WorkoutSet;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.function.IntFunction;
import tools.jackson.databind.annotation.JsonDeserialize;

/** 운동 기록 API의 요청·응답. */
public final class WorkoutDtos {

    private WorkoutDtos() {
    }

    /**
     * 하루 기록 열기.
     *
     * <p>{@code performedOn}을 생략하면 오늘이다. 단 어젯밤 운동이 자정을 넘겨 이어지는 중이면
     * 어제 기록을 연다 — 서버가 정한다.
     */
    public record OpenDayRequest(LocalDate performedOn) {
    }

    /** 하루 기록 열기 결과. {@code created}가 {@code 201}과 {@code 200}을 가른다 */
    public record OpenDayResult(SessionResponse session, boolean created) {
    }

    /**
     * 세트 저장 시각으로 계산한 하루의 시각과 시간. 저장하지 않고 읽을 때 계산한다. 가져온 회차는 일지에 적힌 시간을
     * 쓴다(결정 기록 D-29).
     *
     * @param startedAt 첫 세트 저장 시각. 세트가 없거나 가져온 세트가 섞여 있으면(언제 했는지 모른다) null
     * @param endedAt   마지막 세트 저장 시각. null인 때는 {@code startedAt}과 같다
     * @param duration  산출한 운동 시간. 세트가 없거나, 사후 입력과 시간이 적히지 않은 가져온 일지만 있으면 null
     */
    public record DayTimes(OffsetDateTime startedAt, OffsetDateTime endedAt, Duration duration) {

        public Integer durationSec() {
            return duration == null ? null : (int) duration.toSeconds();
        }

        /** 화면과 그룹 집계가 쓰는 값. 사용자가 고친 값이 있으면 그것을, 없으면 산출값을 쓴다 */
        public Integer effectiveSec(WorkoutSession session) {
            return session.getDurationOverrideSec() != null ? session.getDurationOverrideSec() : durationSec();
        }
    }

    // RIR(V27, 결정 기록 D-44)의 API 문서. 실패 세트인지는 targetReps가, 어떤 RIR이 적용되는지는 effectiveRir이 말한다. 응답의 세 값은
    // 값이 null이어도 늘 온다(REQUIRED) — 값이 비었다는 것과 칸이 없다는 것은 다르다. 화면은 칸이 없으면 RIR을 모르는 서버로 읽는다

    private static final String MANUAL_RIR_INPUT =
            "직접 적은 RIR(몇 번 더 할 수 있었는지). 0~4의 정수이고 4는 4회 이상이다. 0도 적은 값이다. 시간 종목과 GTG는 저장하지 않는다.";
    private static final String TO_FAILURE_INPUT =
            "사용자가 실패로 표시했으면 true. 실패 세트(targetReps가 있는 세트)에 RIR 0을 적용한다. false와 null은 보내지 않은 것과 "
                    + "같아서, 이미 적용한 0을 풀지 않는다. 실패 세트가 아니면 400. 시간 종목과 GTG는 저장하지 않는다.";
    private static final String MANUAL_RIR =
            "직접 적은 RIR. 0~4이고 4는 4회 이상이다. 적지 않았으면 null. 실패·워밍업 세트에 있으면 일반 세트로 되돌릴 때를 위해 "
                    + "남겨 둔 값이라 지금은 적용되지 않는다.";
    private static final String TO_FAILURE =
            "실패 세트에 RIR 0을 적용하는지. 실패 세트인지는 targetReps로 가린다. 이 값이 생기기 전의 실패 세트와 가져온 실패 세트는 "
                    + "false다.";
    private static final String EFFECTIVE_RIR =
            "이 세트에 실제로 적용되는 RIR. 서버가 계산한다. 모르거나 RIR을 두지 않는 세트면 null이고, 0과 다르다.";

    /**
     * 세트 저장.
     *
     * <p>{@code weightKg}·{@code reps}·{@code durationSec} 중 무엇이 필수인지는
     * 종목의 {@code measureType}에 달려 있어 애노테이션으로 못 박지 않는다.
     * 여기서는 형식만 보고, 조합 검증은 서비스가 한다({@code INVALID_MEASURE_INPUT}).
     */
    public record CreateSetRequest(
            @NotNull(message = "필수 항목입니다.") UUID clientSetId,
            @NotNull(message = "필수 항목입니다.") Long exerciseId,
            @DecimalMin(value = "0.0", message = "0 이상이어야 합니다.")
            @Digits(integer = 4, fraction = 2, message = "소수점 두 자리까지 입력할 수 있습니다.")
            BigDecimal weightKg,
            @Max(value = Short.MAX_VALUE, message = "32767 이하여야 합니다.")
            @Min(value = 1, message = "1 이상이어야 합니다.") Integer reps,
            @Min(value = 1, message = "1 이상이어야 합니다.") Integer durationSec,
            Boolean isWarmup,
            @Max(value = Short.MAX_VALUE, message = "32767 이하여야 합니다.")
            @Min(value = 2, message = "2 이상이어야 합니다.") Integer targetReps,
            /** 하루 기록 안의 회차(V23, 결정 기록 D-22). 생략하면 1회차, 0은 GTG(V24, D-23) */
            @Min(value = 0, message = "0 이상이어야 합니다.")
            @Max(value = MAX_ROUND, message = MAX_ROUND + " 이하여야 합니다.") Integer round,
            /** 그때의 몸무게(V25, 결정 기록 D-26). 맨몸·중량 맨몸·어시스트 종목만 담고, 다른 종목에 오면 버린다 */
            @DecimalMin(value = "20", message = "20 이상이어야 합니다.")
            @DecimalMax(value = "300", message = "300 이하여야 합니다.")
            @Digits(integer = 3, fraction = 2, message = "소수점 두 자리까지 입력할 수 있습니다.")
            BigDecimal bodyWeightKg,
            @Schema(description = MANUAL_RIR_INPUT + " 실패·워밍업 세트로 보내도 저장해 두고, 일반 세트로 되돌리면 적용한다.",
                    implementation = Integer.class, types = {"integer", "null"}, minimum = "0", maximum = "4", example = "2")
            RirInput manualRir,
            @Schema(description = TO_FAILURE_INPUT, types = {"boolean", "null"})
            @JsonDeserialize(using = StrictBoolean.class) Boolean toFailure) {

        public boolean warmupOrDefault() {
            return Boolean.TRUE.equals(isWarmup);
        }

        public short roundOrDefault() {
            return round == null ? 1 : round.shortValue();
        }
    }

    /** 하루에 나눌 수 있는 회차 수. DB 제약(V23·V24, 0은 GTG)과 같다 */
    public static final int MAX_ROUND = 20;

    /** 세트 한 건. 세트 저장의 응답 */
    public record SetResponse(Long id,
                              Long sessionId,
                              UUID clientSetId,
                              Long exerciseId,
                              String exerciseName,
                              int round,
                              Short setNo,
                              BigDecimal weightKg,
                              Short reps,
                              Integer durationSec,
                              boolean isWarmup,
                              Short targetReps,
                              BigDecimal bodyWeightKg,
                              @Schema(description = MANUAL_RIR, types = {"integer", "null"}, requiredMode = REQUIRED) Short manualRir,
                              @Schema(description = TO_FAILURE, requiredMode = REQUIRED) boolean toFailure,
                              @Schema(description = EFFECTIVE_RIR, types = {"integer", "null"}, requiredMode = REQUIRED) Short effectiveRir,
                              OffsetDateTime recordedAt) {

        public static SetResponse of(WorkoutSet s, String exerciseName, MeasureType measureType) {
            return new SetResponse(s.getId(), s.getSessionId(), s.getClientSetId(),
                    s.getExerciseId(), exerciseName, s.getRoundNo(), s.getSetNo(), s.getWeightKg(),
                    s.getReps(), s.getDurationSec(), s.isWarmup(), s.getTargetReps(), s.getBodyWeightKg(),
                    s.getManualRir(), s.isToFailure(), s.effectiveRir(measureType), s.getRecordedAt());
        }
    }

    /**
     * 하루 기록 상세 안에서 카드(종목, 회차)별로 묶은 세트. 같은 종목도 회차가 다르면 묶음이 따로다(V23).
     *
     * @param round          하루 기록 안의 회차. 나누지 않았으면 1
     * @param exerciseNameEn 동작 그림 파일 이름을 만든다(화면의 exerciseImage) — "운동 일지 보기"의 종목 카드. 없으면 null
     */
    public record ExerciseGroup(Long exerciseId,
                                int round,
                                String exerciseName,
                                String exerciseNameEn,
                                MeasureType measureType,
                                List<SetInGroup> sets) {
    }

    /** 종목 묶음 안의 세트. 종목 정보는 묶음이 이미 갖고 있어 빼고 담는다 */
    public record SetInGroup(Long id,
                             UUID clientSetId,
                             Short setNo,
                             BigDecimal weightKg,
                             Short reps,
                             Integer durationSec,
                             boolean isWarmup,
                             Short targetReps,
                             BigDecimal bodyWeightKg,
                             @Schema(description = MANUAL_RIR, types = {"integer", "null"}, requiredMode = REQUIRED) Short manualRir,
                             @Schema(description = TO_FAILURE, requiredMode = REQUIRED) boolean toFailure,
                             @Schema(description = EFFECTIVE_RIR, types = {"integer", "null"}, requiredMode = REQUIRED) Short effectiveRir,
                             OffsetDateTime recordedAt) {

        public static SetInGroup of(WorkoutSet s, MeasureType measureType) {
            return new SetInGroup(s.getId(), s.getClientSetId(), s.getSetNo(), s.getWeightKg(),
                    s.getReps(), s.getDurationSec(), s.isWarmup(), s.getTargetReps(), s.getBodyWeightKg(),
                    s.getManualRir(), s.isToFailure(), s.effectiveRir(measureType), s.getRecordedAt());
        }
    }

    /**
     * 하루 기록 상세.
     *
     * <p>{@code exercises}는 <b>수행 순서</b>로 정렬한다 — 각 종목의 가장 이른
     * 저장 시각 오름차순이다. 화면이 운동한 차례대로 그리기 때문이다. 사용자가 순서를 바꿨으면
     * ({@code exerciseOrder}, V18) 그 순서가 앞선다 — 화면은 세트 없는 계획 종목도 이 순서로 놓는다.
     *
     * <p>{@code startedAt}·{@code endedAt}·{@code durationSec}은 세트 저장 시각으로 계산한 값이다. {@code rounds}는 회차마다
     * 같은 계산을 그 회차의 세트로 한 것이다 — 세트가 있는 회차만, 회차 순서대로.
     */
    public record SessionResponse(Long id,
                                  LocalDate performedOn,
                                  Long routineId,
                                  OffsetDateTime startedAt,
                                  OffsetDateTime endedAt,
                                  Integer durationSec,
                                  Integer durationOverrideSec,
                                  Integer effectiveDurationSec,
                                  String memo,
                                  OffsetDateTime createdAt,
                                  OffsetDateTime updatedAt,
                                  List<ExerciseGroup> exercises,
                                  List<CardRef> cardOrder,
                                  List<RoundTimes> rounds) {

        /**
         * @param exercises 이미 순서대로 놓인 카드들
         */
        public static SessionResponse of(WorkoutSession s, DayTimes times, List<ExerciseGroup> exercises,
                                         List<RoundTimes> rounds) {
            return new SessionResponse(s.getId(), s.getPerformedOn(), s.getRoutineId(),
                    times.startedAt(), times.endedAt(), times.durationSec(),
                    s.getDurationOverrideSec(), times.effectiveSec(s), s.getMemo(),
                    s.getCreatedAt(), s.getUpdatedAt(), exercises,
                    s.getCardOrder() == null ? List.of() : s.getCardOrder().stream().map(CardRef::parse).toList(),
                    rounds);
        }
    }

    /**
     * 카드 하나 — (종목, 회차). 카드 순서를 주고받는다.
     */
    public record CardRef(@NotNull(message = "필수 항목입니다.") Long exerciseId,
                          @NotNull(message = "필수 항목입니다.")
                          @Min(value = 0, message = "0 이상이어야 합니다.")
                          @Max(value = MAX_ROUND, message = MAX_ROUND + " 이하여야 합니다.") Integer round) {

        static CardRef parse(String key) {
            int colon = key.indexOf(':');
            return colon < 0
                    ? new CardRef(Long.valueOf(key), 1)
                    : new CardRef(Long.valueOf(key.substring(0, colon)), Integer.valueOf(key.substring(colon + 1)));
        }
    }

    /**
     * 회차 하나의 시각과 시간. 하루 기록의 {@link DayTimes}와 같은 계산을 그 회차의 세트로 한다.
     *
     * @param startedAt   첫 세트 저장 시각. 가져온 회차는 언제 했는지 몰라 null
     * @param durationSec 그 회차의 운동 시간. 가져온 회차는 일지에 적힌 시간(없었으면 null). 사후 입력만 있으면 null. GTG(0)는
     *                    운동 시간에 넣지 않아 시각·시간 모두 null
     */
    public record RoundTimes(int round, OffsetDateTime startedAt, Integer durationSec) {
    }

    /**
     * 세트 저장 결과. {@code created}가 {@code 201}과 {@code 200}을 가른다.
     *
     * <p>같은 {@code clientSetId}로 이미 저장돼 있으면 {@code 200}이라, 클라이언트가
     * "새로 저장됨 / 이미 있던 것"을 구분할 수 있다.
     */
    public record SetSaveResult(SetResponse set, boolean created) {
    }

    /**
     * 다른 앱에서 가져온 세트 하나(「기록가져오기_설계서」). 세트 저장과 같은 규칙으로 저장한다 — 보이는 종목만,
     * 기록 방식이 꼭 받는 값이 있어야 하고, 쓰지 않는 값은 버리며, 같은 {@code clientSetId}는 한 번만.
     */
    public record ImportedSet(ImportedSetIds ids, Long exerciseId, BigDecimal weightKg, Integer reps,
                              Integer durationSec, boolean warmup, Integer targetReps) {

        public UUID clientSetId() {
            return ids.own();
        }

        /** 저장할 {@code clientSetId}. {@code addedCopy}가 null이면 제 번호, 아니면 "새 회차로 추가" 번호의 그 번째 */
        public UUID idToSave(Integer addedCopy) {
            return addedCopy == null ? ids.own() : ids.added().apply(addedCopy);
        }

        // 그 기록 방식의 종목에 저장되는 값. 저장할 때와 이미 있는 세트와 견줄 때 같은 규칙을 쓴다

        public BigDecimal weightFor(MeasureType type) {
            return type.acceptsWeight() ? weightKg : null;
        }

        public Short repsFor(MeasureType type) {
            return type.requiresReps() && reps != null ? reps.shortValue() : null;
        }

        public Integer durationFor(MeasureType type) {
            return type.requiresDuration() ? durationSec : null;
        }

        /** 실패 세트의 목표는 맞을 때만 — 바꾸기로 시간 종목을 골랐으면 목표 없이 본세트로 */
        public Short targetFor(MeasureType type) {
            boolean fits = targetReps != null && type.requiresReps() && !warmup && reps != null && targetReps > reps;
            return fits ? targetReps.shortValue() : null;
        }
    }

    /**
     * 가져온 세트의 고정 번호들(「기록가져오기_설계서」 결정 7). 같은 글이면 늘 같은 값이 나온다.
     *
     * @param own        이 세트의 {@code clientSetId}. 일지 번호가 있으면 그 번호까지 넣어 만든다
     * @param added      겹치는 일지를 사용자가 "새 회차로 추가"했는데 {@code own}이 이미 쓰였을 때의 {@code clientSetId}. 번호 없는
     *                   똑같은 일지는 여럿 추가할 수 있어 몇 번째(0부터)인지를 받는다
     * @param unnumbered 일지 번호 없이 만든 {@code clientSetId} 후보. 번호 있는 일지는 2026-12 이전에 이렇게 저장했다. 세트가 같은
     *                   다른 일지에서도 같은 값이 나온다
     */
    public record ImportedSetIds(UUID own, IntFunction<UUID> added, List<UUID> unnumbered) {
    }

    /**
     * 가져온 일지 하나. 하루에 여럿일 수 있다(오전·오후).
     *
     * @param numbered 원본의 일지 번호가 있는지. 없으면 날짜와 이름만으로 만든 번호라 같은 일지라고 확신할 수 없다
     * @param minutes  일지에 적힌 운동 시간. 그 일지가 들어간 회차의 시간이 된다. 없으면 null
     * @param choice   겹친다는 답({@code 409})을 받고 사용자가 고른 것. 아직 묻지 않았으면 null
     */
    public record ImportedJournal(boolean numbered, Integer minutes, List<ImportedSet> sets, ImportChoice choice) {

        public boolean skipped() {
            return choice == ImportChoice.SKIP;
        }

        /** 운동 시간이 적혀 있는지 */
        public boolean timed() {
            return minutes != null && minutes > 0;
        }
    }

    /** 전에 가져온 기록과 겹치는 일지를 어떻게 할지 — 새 회차로 넣기, 이번에는 건너뛰기 */
    public enum ImportChoice {
        ADD, SKIP
    }

    /**
     * 사용자에게 물어야 하는 까닭 — 전에 가져온 기록과 값이 다름, 번호 없이 가져온 기록의 일부와만 같음(D-30), 번호만 다르고
     * 똑같은 기록이 있음, 번호 없이 가져온 기록과 세트는 같은데 운동 시간이 다름·어느 회차의 것인지 알 수 없음(D-31)
     */
    public enum ImportConflict {
        DIFFERENT, PARTIAL, IDENTICAL, TIME, UNCLEAR
    }

    /**
     * 가져온 일지 하나의 결과.
     *
     * @param sessionId    그날 기록. 모두 건너뛰었고 그날 기록도 없으면 null
     * @param added        새로 넣은 세트 수
     * @param alreadyThere 같은 글을 전에 넣어 이미 있던 세트 수
     * @param skipped      사용자가 건너뛰기로 한 세트 수
     * @param conflict     물어야 해서 넣지 않았으면 그 까닭. 아니면 null
     */
    public record ImportDayResult(Long sessionId, int added, int alreadyThere, int skipped, ImportConflict conflict) {

        public static ImportDayResult skipped(Long sessionId, int sets) {
            return new ImportDayResult(sessionId, 0, 0, sets, null);
        }

        public static ImportDayResult conflict(Long sessionId, ImportConflict conflict) {
            return new ImportDayResult(sessionId, 0, 0, 0, conflict);
        }
    }

    /**
     * 세션 수정. 보내지 않은 항목은 건드리지 않는다.
     *
     * <p><b>값을 비우는 방법</b>: 메모는 빈 문자열, 시간 보정은 {@code 0}을 보낸다.
     * JSON에서 "필드가 없음"과 "null로 보냄"은 Jackson이 똑같이 {@code null}로 주기
     * 때문에, null을 "지우기"로 쓰면 날짜만 고치려는 요청에 메모가 날아간다.
     * 두 필드 모두 빈 문자열·0이 실제 값으로 쓰일 일이 없어 비움 신호로 삼았다.
     *
     * <p>{@code cardOrder}는 카드 순서((종목, 회차), V23). 빈 배열이 "세트 저장 시각 순으로 되돌리기"다.
     * {@code exerciseOrder}(종목 id, V18)는 회차 전의 화면이 보내던 것이라 받기만 한다 — 모두 1회차로 본다.
     */
    public record UpdateSessionRequest(
            @Size(max = 2000, message = "2000자 이하여야 합니다.") String memo,
            LocalDate performedOn,
            @Min(value = 0, message = "0 이상이어야 합니다.") Integer durationOverrideSec,
            @Size(max = 100, message = "100개 이하여야 합니다.")
            List<@NotNull(message = "필수 항목입니다.") Long> exerciseOrder,
            @Size(max = 100, message = "100개 이하여야 합니다.")
            List<@NotNull(message = "필수 항목입니다.") @Valid CardRef> cardOrder) {
    }

    /**
     * 세트 수정.
     *
     * <p>여기는 {@link Optional}을 쓰지 않는다 — 중량·횟수·시간은 측정 유형이 요구하면
     * 반드시 있어야 하는 값이라 "지운다"는 선택지가 없다. {@code null}은 그대로
     * "건드리지 않음"이다. 실패 세트의 목표 횟수({@code targetReps})는 지울 수 있어 {@code 0}을 "지움(메인 세트로)"으로 쓴다.
     * RIR({@code manualRir})은 0도 적는 값이라 {@code null}이 "지움"이다 — 보내지 않은 것과 {@link RirInput}이 가른다.
     */
    public record UpdateSetRequest(
            @DecimalMin(value = "0.0", message = "0 이상이어야 합니다.")
            @Digits(integer = 4, fraction = 2, message = "소수점 두 자리까지 입력할 수 있습니다.")
            BigDecimal weightKg,
            @Max(value = Short.MAX_VALUE, message = "32767 이하여야 합니다.")
            @Min(value = 1, message = "1 이상이어야 합니다.") Integer reps,
            @Min(value = 1, message = "1 이상이어야 합니다.") Integer durationSec,
            Boolean isWarmup,
            @Max(value = Short.MAX_VALUE, message = "32767 이하여야 합니다.")
            @Min(value = 0, message = "0 이상이어야 합니다.") Integer targetReps,
            /** 그때의 몸무게. 맨몸·중량 맨몸·어시스트 종목만 — 카드의 체중 칸을 고치면 그 카드의 세트를 함께 고친다 */
            @DecimalMin(value = "20", message = "20 이상이어야 합니다.")
            @DecimalMax(value = "300", message = "300 이하여야 합니다.")
            @Digits(integer = 3, fraction = 2, message = "소수점 두 자리까지 입력할 수 있습니다.")
            BigDecimal bodyWeightKg,
            @Schema(description = MANUAL_RIR_INPUT + " 보내지 않으면 그대로 두고, null이면 지운다. 고치기 전이나 후에 일반 "
                    + "세트일 때만 바꾼다 — 그 밖에는 오류 없이 남겨 둔 값을 그대로 둔다.",
                    implementation = Integer.class, types = {"integer", "null"}, minimum = "0", maximum = "4", example = "2")
            RirInput manualRir,
            @Schema(description = TO_FAILURE_INPUT, types = {"boolean", "null"})
            @JsonDeserialize(using = StrictBoolean.class) Boolean toFailure) {
    }

    /** 히스토리 목록의 종목 참조. "최근 사용" 탭과 종목 상세 이동이 {@code id}를 쓴다 */
    public record ExerciseRef(Long id, String nameKo) {
    }

    /**
     * 히스토리 한 건. 세트는 담지 않는 요약이다.
     *
     * <p>{@code exercises}를 이름 배열이 아니라 {@code id}를 가진 객체로 내리는 것은,
     * 목록에서 종목 상세나 프리필로 이어가려면 ID가 있어야 하기 때문이다.
     * 이름으로 역조회하면 동명 종목을 구분하지 못한다.
     */
    public record SessionSummary(Long id,
                                 LocalDate performedOn,
                                 Integer effectiveDurationSec,
                                 int setCount,
                                 int exerciseCount,
                                 List<ExerciseRef> exercises) {
    }

    /** 캘린더의 하루. 운동한 날만 담는다. 하루에 기록이 하나라 날짜면 충분하다 */
    public record CalendarDay(LocalDate date) {
    }

    /**
     * 직전 수행 기록. 종목을 고르는 순간 세트 행을 채우는 데 쓴다.
     *
     * <p>세트에 {@code id}를 담지 않는다 — 새 기록에 채워 넣을 참조값이지 편집 대상
     * 행이 아니다. 프리필된 행은 완료 체크 시점에 새로 저장된다.
     */
    public record LastPerformanceResponse(Long exerciseId,
                                          String exerciseName,
                                          MeasureType measureType,
                                          Long sessionId,
                                          LocalDate performedOn,
                                          List<LastPerformanceSet> sets) {
    }

    /**
     * 직전 수행 기록의 세트. 워밍업도 담고 {@code isWarmup}으로 구분한다.
     *
     * <p>RIR은 적용되는 값만 담는다(결정 기록 D-46) — 고르는 자리에 참고로 보일 뿐 새 세트에 옮기지 않아서, 직접 적은 값인지
     * 실패로 표시했는지는 필요 없다.
     */
    public record LastPerformanceSet(Short setNo,
                                     BigDecimal weightKg,
                                     Short reps,
                                     Integer durationSec,
                                     boolean isWarmup,
                                     Short targetReps,
                                     BigDecimal bodyWeightKg,
                                     @Schema(description = EFFECTIVE_RIR, types = {"integer", "null"}, requiredMode = REQUIRED) Short effectiveRir) {

        public static LastPerformanceSet of(WorkoutSet s, MeasureType measureType) {
            return new LastPerformanceSet(s.getSetNo(), s.getWeightKg(), s.getReps(),
                    s.getDurationSec(), s.isWarmup(), s.getTargetReps(), s.getBodyWeightKg(), s.effectiveRir(measureType));
        }
    }

    /** 종목 기록의 하루 — 그날 그 종목의 세트. 회차 순이고 GTG는 맨 뒤다 */
    public record ExerciseHistoryDay(Long sessionId, LocalDate performedOn, List<ExerciseHistorySet> sets) {
    }

    /**
     * 종목 기록의 세트. 워밍업도 담고 {@code isWarmup}으로 구분한다.
     *
     * <p>직전 기록의 세트({@link LastPerformanceSet})와 따로 둔다 — 그쪽은 회차 하나만 골라 줘서 회차가 필요 없지만, 여기는
     * 하루의 모든 회차를 담아 어느 회차인지 알아야 한다(결정 기록 D-34).
     *
     * @param round 하루 기록 안의 회차. 0은 GTG
     */
    public record ExerciseHistorySet(int round,
                                     Short setNo,
                                     BigDecimal weightKg,
                                     Short reps,
                                     Integer durationSec,
                                     boolean isWarmup,
                                     Short targetReps,
                                     BigDecimal bodyWeightKg,
                                     @Schema(description = EFFECTIVE_RIR, types = {"integer", "null"}, requiredMode = REQUIRED) Short effectiveRir) {

        public static ExerciseHistorySet of(WorkoutSet s, MeasureType measureType) {
            return new ExerciseHistorySet(s.getRoundNo(), s.getSetNo(), s.getWeightKg(), s.getReps(),
                    s.getDurationSec(), s.isWarmup(), s.getTargetReps(), s.getBodyWeightKg(), s.effectiveRir(measureType));
        }
    }

    /** 캘린더 월별 요약 */
    public record CalendarResponse(int year, int month, List<CalendarDay> days) {
    }
}
