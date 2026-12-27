package com.fitness.backend.routine.web;

import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.domain.VolumeVerdict;
import com.fitness.backend.exercise.domain.Equipment;
import com.fitness.backend.exercise.domain.MeasureType;
import com.fitness.backend.routine.domain.RoutineEnums.Author;
import com.fitness.backend.routine.domain.RoutineEnums.FeedbackRating;
import com.fitness.backend.routine.domain.RoutineEnums.FeedbackReason;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** 오늘의 루틴 API의 요청·응답. */
public final class RoutineDtos {

    private RoutineDtos() {
    }

    /**
     * 하루 루틴.
     *
     * @param reason        왜 오늘 이 부위인지 — 규칙이 실제로 본 값으로 쓴 한 줄. 2026-11-12 전에 만든 루틴은 null
     * @param comment       종목·순서를 그렇게 고른 이유. LLM이 쓰거나(숫자 없음) 규칙 문장. 교체·빼기를 했으면
     *                      지금 남은 항목으로 다시 고른 규칙 문장
     * @param lowConfidence 기록이 적어 판정 신뢰도가 낮다 — 화면이 "기록이 쌓일수록…" 안내를 띄운다
     * @param totalSets     빼지 않은 항목의 계획 세트 합
     * @param doneSets      빼지 않은 항목마다 min(그날 체크한 세트, 계획)의 합 — 진행 표시용
     * @param askFeedback   오늘 루틴이고, 루틴 부위를 체크했고, 아직 답하지 않았다
     */
    public record RoutineResponse(Long id,
                                  LocalDate routineDate,
                                  LocalDate referenceDate,
                                  Author generatedBy,
                                  String reason,
                                  String comment,
                                  boolean lowConfidence,
                                  int totalSets,
                                  int doneSets,
                                  List<RoutineItemResponse> items,
                                  FeedbackState feedback,
                                  boolean askFeedback) {
    }

    /**
     * 루틴 항목.
     *
     * @param targetMin       반복 범위. 시간 종목은 초다
     * @param basisWeeklySets 근거 — 만든 날의 최근 4주 주당 평균
     * @param doneSets        그날 이 종목의 체크한 본세트 수
     * @param adjusted        교체·세트 조정·빼기 중 하나라도 했다
     */
    public record RoutineItemResponse(Long id,
                                      int position,
                                      MuscleGroup muscleGroup,
                                      String muscleLabel,
                                      Long exerciseId,
                                      String exerciseName,
                                      String exerciseNameEn,
                                      MeasureType measureType,
                                      Equipment equipment,
                                      int plannedSets,
                                      int targetMin,
                                      int targetMax,
                                      boolean firstTime,
                                      BigDecimal basisWeeklySets,
                                      VolumeVerdict basisVerdict,
                                      String basisVerdictLabel,
                                      boolean removed,
                                      boolean adjusted,
                                      int doneSets) {
    }

    public record FeedbackState(FeedbackRating rating, FeedbackReason reason, boolean skipped) {
    }

    /** 한 요청에 담을 수 있는 {@code expected…} 값의 수 */
    private static final int MAX_EXPECTED = 10;

    /**
     * 후보정 — 종목 교체와 세트 조정. 보내지 않은 항목은 그대로 둔다.
     *
     * <p>{@code expected…}는 고칠 때 화면이 알던 값이다. 항목의 지금 값이 그 안에 없으면 고치지 않는다(결정 기록 D-43). 앞서 보낸 것이
     * 저장됐는지 모르면 둘 이상일 수 있다. 둘 다 없으면 이 값을 모르는 예전 화면이다.
     */
    public record UpdateItemRequest(Long exerciseId,
                                    @Min(value = 1, message = "1 이상이어야 합니다.")
                                    @Max(value = 10, message = "10 이하여야 합니다.") Integer plannedSets,
                                    @Size(min = 1, max = MAX_EXPECTED, message = "1~10개여야 합니다.")
                                    List<@NotNull(message = "필수 항목입니다.")
                                         @Positive(message = "1 이상이어야 합니다.") Long> expectedExerciseIds,
                                    @Size(min = 1, max = MAX_EXPECTED, message = "1~10개여야 합니다.")
                                    List<@NotNull(message = "필수 항목입니다.")
                                         @Min(value = 1, message = "1 이상이어야 합니다.")
                                         @Max(value = 10, message = "10 이하여야 합니다.") Integer> expectedPlannedSets) {

        /** 예전 화면이 아닌데 확인할 값을 빠뜨렸다. 예전 화면의 요청으로 받으면 확인하지 않고 덮어쓴다 */
        public boolean lacksExpected() {
            if (expectedExerciseIds == null) {
                return expectedPlannedSets != null;
            }
            return plannedSets != null && expectedPlannedSets == null;
        }
    }

    /** 만족도. 답하거나({@code rating}, 보통·별로면 {@code reason}) 건너뛴다({@code skipped: true}) */
    public record FeedbackRequest(FeedbackRating rating, FeedbackReason reason, Boolean skipped) {
    }

    /**
     * 교체 후보. 같은 부위에서 기구가 다른 종목이 먼저 온다.
     *
     * @param sameEquipment 지금 종목과 기구가 같다 — 화면이 묶어서 뒤에 보인다
     */
    public record AlternativeResponse(Long exerciseId,
                                      String exerciseName,
                                      String exerciseNameEn,
                                      Equipment equipment,
                                      MeasureType measureType,
                                      boolean firstTime,
                                      boolean sameEquipment) {
    }

    /** 생성 결과. {@code created}가 {@code 201}과 {@code 200}을 가른다 */
    public record CreateResult(RoutineResponse routine, boolean created) {
    }
}
