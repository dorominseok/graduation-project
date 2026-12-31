package com.fitness.backend.workout.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fitness.backend.exercise.domain.MeasureType;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.test.util.ReflectionTestUtils;

/** 세트에 적용되는 RIR과, 세트 종류를 바꿀 때 남고 지워지는 것(결정 기록 D-44). */
class RirTest {

    @ParameterizedTest(name = "{0} · 회차 {1} · 워밍업 {2} · 목표 {3} · 실패 표시 {4} · 적은 값 {5} → {6}")
    @CsvSource(nullValues = "-", value = {
            // 일반 세트는 적은 값 그대로. 적지 않은 것과 0은 다르다
            "WEIGHT_REPS, 1, false, -, false, -, -",
            "WEIGHT_REPS, 1, false, -, false, 0, 0",
            "WEIGHT_REPS, 1, false, -, false, 2, 2",
            "WEIGHT_REPS, 1, false, -, false, 4, 4",
            "WEIGHT_REPS, 2, false, -, false, 3, 3",
            // 실패로 표시한 세트만 0. 전의 실패와 가져온 실패는 모른다
            "WEIGHT_REPS, 1, false, 10, true, -, 0",
            "WEIGHT_REPS, 1, false, 10, true, 2, 0",
            "WEIGHT_REPS, 1, false, 10, false, -, -",
            "WEIGHT_REPS, 1, false, 10, false, 2, -",
            // 두지 않는 세트는 실패로 표시했거나 값이 있어도 없다
            "WEIGHT_REPS, 1, true, -, false, 2, -",
            "WEIGHT_REPS, 1, true, 10, true, 2, -",
            "WEIGHT_REPS, 0, false, -, false, 2, -",
            "WEIGHT_REPS, 0, false, 10, true, 2, -",
            "TIME, 1, false, -, false, 2, -",
            "TIME, 1, false, 10, true, 2, -",
            // 실패 세트가 아니면 표시가 남아 있어도 적은 값이다
            "WEIGHT_REPS, 1, false, -, true, 2, 2",
            "WEIGHT_REPS, 1, false, -, true, -, -",
    })
    @DisplayName("적용되는 RIR")
    void effective(MeasureType type, short round, boolean warmup, Short target, boolean toFailure, Short manual,
                   Short expected) {
        assertThat(Rir.effective(type, round, warmup, target, toFailure, manual)).isEqualTo(expected);
    }

    @ParameterizedTest
    @EnumSource(MeasureType.class)
    @DisplayName("횟수로 재는 종목은 모두 RIR을 두고 시간 종목은 두지 않는다. GTG는 어느 종목이든 두지 않는다")
    void accepts(MeasureType type) {
        assertThat(Rir.accepts(type, (short) 1)).isEqualTo(type != MeasureType.TIME);
        assertThat(Rir.accepts(type, (short) 20)).isEqualTo(type != MeasureType.TIME);
        assertThat(Rir.accepts(type, WorkoutSet.GTG_ROUND)).isFalse();
    }

    @Test
    @DisplayName("실패로 표시하면 0이고, 일반 세트로 되돌리면 적어 둔 값이 돌아온다. 적은 것이 없었으면 비어 있다")
    void failureAndBack() {
        for (Short manual : new Short[] {null, 0, 2}) {
            WorkoutSet set = set(manual);
            set.modify(null, null, null, null, 12);
            assertThat(rir(set)).isNull();
            set.markToFailure();
            assertThat(rir(set)).isEqualTo((short) 0);
            assertThat(set.getManualRir()).isEqualTo(manual);

            set.modify(BigDecimal.TEN, (short) 9, null, false, 11);
            assertThat(rir(set)).isEqualTo((short) 0);

            set.modify(null, null, null, null, 0);
            assertThat(rir(set)).isEqualTo(manual);
            assertThat(set.isToFailure()).isFalse();
        }
    }

    @Test
    @DisplayName("워밍업으로 바꾸면 실패 표시는 지워지고 적어 둔 값은 남는다")
    void warmupAndBack() {
        WorkoutSet set = set((short) 2);
        set.modify(null, null, null, null, 12);
        set.markToFailure();

        set.modify(null, null, null, true, null);
        assertThat(rir(set)).isNull();
        assertThat(set.getManualRir()).isEqualTo((short) 2);

        set.modify(null, null, null, false, 12);
        assertThat(rir(set)).isNull();
        set.modify(null, null, null, false, 0);
        assertThat(rir(set)).isEqualTo((short) 2);
    }

    @Test
    @DisplayName("일반 세트에 실패 표시만 남아 있으면(이 칸을 모르는 서버가 실패를 지운 것) 표시가 없는 것으로 보고, 다시 실패가 되어도 이어받지 않는다")
    void staleMark() {
        WorkoutSet set = set((short) 3);
        ReflectionTestUtils.setField(set, "toFailure", true);
        assertThat(set.isToFailure()).isFalse();
        assertThat(rir(set)).isEqualTo((short) 3);

        set.modify(null, null, null, null, 12);
        assertThat(set.isToFailure()).isFalse();
        assertThat(rir(set)).isNull();
    }

    @Test
    @DisplayName("실패 세트가 아니면 실패로 표시할 수 없다")
    void markNeedsFailureSet() {
        assertThatThrownBy(() -> set(null).markToFailure()).isInstanceOf(IllegalStateException.class);
    }

    private static Short rir(WorkoutSet set) {
        return set.effectiveRir(MeasureType.WEIGHT_REPS);
    }

    private static WorkoutSet set(Short manualRir) {
        WorkoutSet set = WorkoutSet.record(1L, 1L, (short) 1, BigDecimal.TEN, (short) 10, null, false,
                OffsetDateTime.now(), UUID.randomUUID());
        set.changeManualRir(manualRir);
        return set;
    }
}
