package com.fitness.backend.workout.domain;

import com.fitness.backend.exercise.domain.MeasureType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * 완료 체크한 세트 하나.
 *
 * <p>계획 행은 여기 오지 않는다 — 루틴에 미리 표시된 행은 계획일 뿐이고,
 * 사용자가 완료 체크를 한 세트만 저장한다.
 *
 * <p>{@code recordedAt}은 {@code BaseCreatedEntity}를 상속하지 않고 직접 갖는다.
 * 이름은 감사 값처럼 보이지만 운동 시간 산출에 쓰이는 <b>도메인 값</b>이라
 * 세트를 수정해도 갱신되면 안 된다.
 */
@Entity
@Getter
@Table(name = "workout_sets")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class WorkoutSet {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "session_id", nullable = false)
    private Long sessionId;

    @Column(name = "exercise_id", nullable = false)
    private Long exerciseId;

    /**
     * 저장 시점에 부여하고 이후 재부여하지 않는다. 세트를 지우면 구멍이 생길 수
     * 있으나(1, 2, 4) 화면은 배열 순번으로 그리므로 사용자에게는 보이지 않는다.
     */
    @Column(name = "set_no", nullable = false)
    private Short setNo;

    /**
     * 하루 기록 안의 회차(V23, 결정 기록 D-22). 오전·오후처럼 하루에 다시 운동하면 2회차로 나눠 기록한다. 기존 세트와
     * 회차를 나누지 않은 기록은 1회차다. 같은 종목도 회차가 다르면 카드가 따로다 — {@code setNo}도 (종목, 회차)마다 센다.
     */
    @Column(name = "round_no", nullable = false)
    private short roundNo = 1;

    /**
     * GTG(틈틈이 하는 가벼운 세트)의 회차 번호(V24, 결정 기록 D-23). 하루 하나다. 운동 시간·부위별 볼륨·회복·루틴·1RM·
     * 직전 기록·운동한 날 수에 넣지 않는다 — 쿼리는 {@code w.roundNo <> 0}으로 거른다.
     */
    public static final short GTG_ROUND = 0;

    @Column(name = "weight_kg", precision = 6, scale = 2)
    private BigDecimal weightKg;

    private Short reps;

    @Column(name = "duration_sec")
    private Integer durationSec;

    @Column(name = "is_warmup", nullable = false)
    private boolean isWarmup;

    /**
     * 실패 세트의 목표 횟수(V21, 결정 기록 D-15). 있으면 실패 세트 — {@code reps}는 해낸 횟수이고 목표보다 적다.
     * 분석은 해낸 횟수의 본세트로 센다. 메인·워밍업 세트는 {@code null}.
     */
    @Column(name = "target_reps")
    private Short targetReps;

    /**
     * 그때의 몸무게(V25, 결정 기록 D-26). 맨몸·중량 맨몸·어시스트 종목만 — 실제로 든 무게는 몸무게, 몸무게 + 추가 중량,
     * 몸무게 − 보조 무게다. 몸무게를 적지 않았으면 null
     */
    @Column(name = "body_weight_kg", precision = 5, scale = 2)
    private BigDecimal bodyWeightKg;

    /**
     * 직접 적은 RIR(V27, 결정 기록 D-44). 0~4이고 4는 "4회 이상"이다. 적지 않았으면 {@code null}이고 0과 다르다.
     *
     * <p>실패·워밍업 세트로 바꿔도 지우지 않는다. 일반 세트로 되돌리면 적어 둔 값이 돌아와야 해서다. 그래서 값이 있어도 이 세트에
     * 적용되는 RIR은 아닐 수 있다 — 보이거나 계산할 때는 {@link #effectiveRir}을 쓴다.
     */
    @Column(name = "manual_rir")
    private Short manualRir;

    /**
     * 실패 세트에 RIR 0을 저절로 적용하는지(V27, 결정 기록 D-44). 사용자가 실패로 표시한 세트만 true다.
     *
     * <p>실패 세트인지는 {@code targetReps}가 정한다. 이 칸이 생기기 전의 실패 세트와 가져온 실패 세트는 정말 한계까지 했는지 알 수
     * 없어 false로 두고 RIR을 비운다 — false라고 일반 세트인 것은 아니다.
     */
    @Column(name = "to_failure", nullable = false)
    private boolean toFailure;

    @Column(name = "recorded_at", nullable = false)
    private OffsetDateTime recordedAt;

    /**
     * 멱등 키. 클라이언트가 완료 체크 시점에 만든 UUID이고
     * {@code (session_id, client_set_id)}에 UNIQUE가 걸려 있다.
     *
     * <p>요청이 저장까지 끝난 뒤 응답만 유실되면 클라이언트는 실패로 보고 재전송하는데,
     * 이 키가 없으면 같은 세트가 2행이 된다. 중복 세트는 볼륨 과대 집계이고
     * 부족한 부위를 충분한 것으로 올려 <b>약점을 놓치는 방향</b>으로 판정을 틀리게 한다.
     */
    @Column(name = "client_set_id", nullable = false)
    private UUID clientSetId;

    private WorkoutSet(Long sessionId, Long exerciseId, short roundNo, Short setNo, BigDecimal weightKg,
                       Short reps, Integer durationSec, boolean isWarmup,
                       OffsetDateTime recordedAt, UUID clientSetId) {
        this.sessionId = sessionId;
        this.exerciseId = exerciseId;
        this.roundNo = roundNo;
        this.setNo = setNo;
        this.weightKg = weightKg;
        this.reps = reps;
        this.durationSec = durationSec;
        this.isWarmup = isWarmup;
        this.recordedAt = recordedAt;
        this.clientSetId = clientSetId;
    }

    public static WorkoutSet record(Long sessionId, Long exerciseId, Short setNo, BigDecimal weightKg,
                                    Short reps, Integer durationSec, boolean isWarmup,
                                    OffsetDateTime recordedAt, UUID clientSetId) {
        return new WorkoutSet(sessionId, exerciseId, (short) 1, setNo, weightKg, reps,
                durationSec, isWarmup, recordedAt, clientSetId);
    }

    /**
     * 사후 수정. {@code null}로 온 항목은 건드리지 않는다 — 부분 수정이라
     * 보내지 않은 필드는 그대로 두어야 한다.
     *
     * <p>실패 세트가 아니게 되면 RIR 0을 적용하던 것도 끝난다. 적어 둔 RIR은 남긴다({@link #manualRir}).
     *
     * @param targetReps 실패 세트의 목표 횟수. {@code 0}이면 실패를 지운다(메인 세트로). 워밍업이 되면 저절로 지운다
     */
    public void modify(BigDecimal weightKg, Short reps, Integer durationSec, Boolean isWarmup, Integer targetReps) {
        boolean wasFailure = this.targetReps != null;
        if (weightKg != null) {
            this.weightKg = weightKg;
        }
        if (reps != null) {
            this.reps = reps;
        }
        if (durationSec != null) {
            this.durationSec = durationSec;
        }
        if (isWarmup != null) {
            this.isWarmup = isWarmup;
        }
        if (targetReps != null) {
            this.targetReps = targetReps == 0 ? null : targetReps.shortValue();
        }
        if (this.isWarmup) {
            this.targetReps = null;
        }
        // 일반 세트였는데 true면 이 칸을 모르는 서버가 실패를 지우며 남긴 것이다. 다시 실패가 되어도 이어받지 않는다
        this.toFailure = this.toFailure && wasFailure && this.targetReps != null;
    }

    /** 사용자가 실패로 표시했다. 실패 세트여야 한다. 되돌리는 것은 {@link #modify}가 실패를 지울 때뿐이다 */
    public void markToFailure() {
        if (targetReps == null) {
            throw new IllegalStateException("실패 세트가 아니다");
        }
        this.toFailure = true;
    }

    /** 실패 세트가 아니면 저장된 값과 관계없이 false다 — 이 칸을 모르는 서버가 실패를 지우면 true가 남는다 */
    public boolean isToFailure() {
        return targetReps != null && toFailure;
    }

    /** 이 세트에 적용되는 RIR. 모르면 null */
    public Short effectiveRir(MeasureType measureType) {
        return Rir.effective(measureType, roundNo, isWarmup, targetReps, toFailure, manualRir);
    }

    /** 적은 RIR이 그대로 적용되는 세트인지. 실패·워밍업 세트에 있는 값은 되돌릴 때를 위해 둔 것이다 */
    public boolean usesManualRir(MeasureType measureType) {
        return Rir.accepts(measureType, roundNo) && !isWarmup && targetReps == null;
    }

    /** 적은 RIR을 바꾼다. 다른 값과 달리 {@code null}이 "지움"이다 — 0도 적은 값이라 지우는 표시로 쓸 수 없다 */
    public void changeManualRir(Short manualRir) {
        this.manualRir = manualRir;
    }

    /**
     * 다른 앱에서 가져온 세트인지. 화면이 만드는 {@code clientSetId}는 버전 4, 가져오기의 고정 번호는 버전 5다. 가져온 세트의
     * 저장 시각은 지어낸 값이라 시각·시간 계산에 쓰지 않는다
     */
    public boolean isImported() {
        return isImported(clientSetId);
    }

    /** 세트를 다 읽지 않는 조회(회복 지도)도 같은 규칙을 쓴다 */
    public static boolean isImported(UUID clientSetId) {
        return clientSetId.version() == 5;
    }

    /** 몸무게를 고친다. {@code null}은 "바꾸지 않음"이다 */
    public void changeBodyWeight(BigDecimal bodyWeightKg) {
        if (bodyWeightKg != null) {
            this.bodyWeightKg = bodyWeightKg;
        }
    }

    /** 그날 GTG 회차의 세트인지 */
    public boolean isGtg() {
        return roundNo == GTG_ROUND;
    }
}
