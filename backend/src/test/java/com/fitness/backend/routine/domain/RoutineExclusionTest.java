package com.fitness.backend.routine.domain;

import static com.fitness.backend.analysis.domain.MuscleGroup.BACK;
import static com.fitness.backend.analysis.domain.MuscleGroup.BICEPS;
import static com.fitness.backend.analysis.domain.MuscleGroup.CALVES;
import static com.fitness.backend.analysis.domain.MuscleGroup.CHEST;
import static com.fitness.backend.analysis.domain.MuscleGroup.CORE;
import static com.fitness.backend.analysis.domain.MuscleGroup.DELT_FRONT;
import static com.fitness.backend.analysis.domain.MuscleGroup.DELT_REAR;
import static com.fitness.backend.analysis.domain.MuscleGroup.FOREARMS;
import static com.fitness.backend.analysis.domain.MuscleGroup.POSTERIOR;
import static com.fitness.backend.analysis.domain.MuscleGroup.QUADS;
import static com.fitness.backend.analysis.domain.MuscleGroup.TRICEPS;
import static com.fitness.backend.routine.domain.RoutineExclusion.Reason.BUNDLE_RECOVERING;
import static com.fitness.backend.routine.domain.RoutineExclusion.Reason.SELF_RECOVERING;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.routine.domain.RoutineExclusion.Excluded;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 회복 때문에 오늘 루틴에서 빠지는 부위와 이유. 루틴과 회복 지도가 같이 쓰는 규칙이라 경우마다 고정한다. */
class RoutineExclusionTest {

    @Test
    @DisplayName("회복 중인 부위는 본인이 이유고, 같은 묶음의 회복된 부위는 그 부위가 이유다")
    void selfAndBundle() {
        // 가슴만 피로가 기준 이상 — 삼두·등은 회복됐다
        Map<MuscleGroup, Excluded> excluded = RoutineExclusion.of(Set.of(CHEST));

        assertEquals(Set.of(CHEST, DELT_FRONT, TRICEPS), excluded.keySet(), "밀기 묶음만 빠진다");
        assertEquals(new Excluded(SELF_RECOVERING, List.of()), excluded.get(CHEST));
        assertEquals(new Excluded(BUNDLE_RECOVERING, List.of(CHEST)), excluded.get(TRICEPS), "회복된 삼두도 빠진다");
        assertEquals(new Excluded(BUNDLE_RECOVERING, List.of(CHEST)), excluded.get(DELT_FRONT), "기록이 없는 부위도 빠진다");
    }

    @Test
    @DisplayName("같은 묶음에서 둘이 회복 중이면 남은 부위의 이유에 둘 다 담긴다")
    void twoCausesInOneBundle() {
        Map<MuscleGroup, Excluded> excluded = RoutineExclusion.of(Set.of(BICEPS, DELT_REAR));

        assertEquals(Set.of(BACK, DELT_REAR, BICEPS), excluded.keySet());
        assertEquals(new Excluded(BUNDLE_RECOVERING, List.of(DELT_REAR, BICEPS)), excluded.get(BACK));
        assertEquals(SELF_RECOVERING, excluded.get(BICEPS).reason(), "본인이 회복 중이면 묶음보다 본인이 이유다");
    }

    @Test
    @DisplayName("하체도 묶음이다 — 앞허벅지가 회복 중이면 뒤허벅지·둔근도 빠진다")
    void lowerBundle() {
        Map<MuscleGroup, Excluded> excluded = RoutineExclusion.of(Set.of(QUADS));

        assertEquals(Set.of(QUADS, POSTERIOR), excluded.keySet());
        assertEquals(new Excluded(BUNDLE_RECOVERING, List.of(QUADS)), excluded.get(POSTERIOR));
    }

    @Test
    @DisplayName("코어는 묶음이 없다 — 코어만 빠지고, 다른 묶음이 회복 중이어도 코어는 남는다")
    void coreHasNoBundle() {
        assertEquals(Map.of(CORE, new Excluded(SELF_RECOVERING, List.of())),
                RoutineExclusion.of(Set.of(CORE)));

        Map<MuscleGroup, Excluded> everyBundle = RoutineExclusion.of(Set.of(CHEST, BACK, QUADS));
        assertEquals(8, everyBundle.size(), "묶음 셋의 여덟 부위");
        assertTrue(!everyBundle.containsKey(CORE));
    }

    @Test
    @DisplayName("종아리·전완은 루틴이 고르지 않는 부위라 빠진다고 하지 않고 다른 부위를 빼지도 않는다")
    void displayOnlyMusclesAreIgnored() {
        assertTrue(RoutineExclusion.of(Set.of(CALVES, FOREARMS)).isEmpty());
    }

    @Test
    @DisplayName("피로가 기준 이상인 부위가 없으면 아무것도 빠지지 않는다")
    void nothingRecovering() {
        assertTrue(RoutineExclusion.of(Set.of()).isEmpty());
    }
}
