package com.fitness.backend.workout.service;

import com.fitness.backend.exercise.domain.Exercise;
import com.fitness.backend.exercise.domain.MeasureType;
import com.fitness.backend.workout.domain.WorkoutSet;
import com.fitness.backend.workout.web.WorkoutDtos.ImportConflict;
import com.fitness.backend.workout.web.WorkoutDtos.ImportedJournal;
import com.fitness.backend.workout.web.WorkoutDtos.ImportedSet;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * 가져온 일지가 그날 기록의 어디에 놓이는지 정한다(「기록가져오기_설계서」 7장, 결정 기록 D-28). DB를 읽거나 쓰지 않는다.
 *
 * <p>전에 가져온 일지인지는 세트의 고정 번호로 찾고, 찾은 세트의 값이 글과 같은지 본다.
 * <ul>
 *   <li>원본 일지 번호로 찾았고 값이 모두 같다 → 그 일지다. 없는 세트만 그 회차에 이어 넣는다.
 *   <li>일지 번호 없이 만든 옛 고정 번호로 찾았다 → 그날의 다른 일지도 같은 번호가 나오므로, 모든 세트가 있고 값도 같을
 *       때만 그 일지로 본다.
 *   <li>찾았는데 값이 다르다 → 같은 날의 다른 일지인지, 어느 한쪽에서 고친 것인지 알 수 없다. 묻는다.
 *   <li>찾지 못했는데 똑같은 회차가 있다 → 같은 운동을 두 번 한 것인지, 원본에서 일지 번호가 밀린 것인지 알 수 없다. 묻는다.
 *   <li>그 밖에는 새 일지다. 다음 회차로 넣는다.
 * </ul>
 */
final class ImportPlanner {

    private ImportPlanner() {
    }

    /**
     * @param round      이어 넣을 회차. 새 회차로 넣어야 하면 null
     * @param present    이미 있어 넣지 않을 세트의 자리(0부터)
     * @param useAddedId 넣을 때 {@code addedId}를 쓴다 — {@code clientSetId}를 이미 다른 세트가 쓰고 있다
     * @param conflict   사용자에게 물어야 하는 까닭. 아니면 null. 사용자가 "새 회차로 추가"를 고르면 나머지 값대로 넣는다
     */
    record Placement(Integer round, Set<Integer> present, boolean useAddedId, ImportConflict conflict) {
    }

    /**
     * @param existing  그날 이미 있는 세트. 저장 순서대로
     * @param exercises {@code existing}의 종목들
     * @return {@code journals}와 같은 순서
     */
    static List<Placement> plan(List<WorkoutSet> existing, Map<Long, Exercise> exercises,
                                List<ImportedJournal> journals) {
        Map<UUID, WorkoutSet> open = existing.stream()
                .collect(Collectors.toMap(WorkoutSet::getClientSetId, Function.identity()));
        Set<UUID> all = Set.copyOf(open.keySet());
        Placement[] result = new Placement[journals.size()];

        // 분명한 것부터 짝을 짓고 그 세트를 뺀다 — 옛 고정 번호는 그날 일지끼리 겹쳐서, 순서대로만 보면 오후 일지가 오전
        // 일지의 세트를 자기 것으로 잘못 찾는다
        for (int j = 0; j < result.length; j++) {
            result[j] = findSame(journals.get(j), open, exercises);
        }
        for (int j = 0; j < result.length; j++) {
            if (result[j] == null) {
                ImportedJournal journal = journals.get(j);
                boolean ownTaken = journal.sets().stream().anyMatch(set -> all.contains(set.clientSetId()));
                result[j] = new Placement(null, Set.of(), ownTaken, conflictOf(journal, open, exercises));
            }
        }
        return List.of(result);
    }

    private static Placement findSame(ImportedJournal journal, Map<UUID, WorkoutSet> open,
                                      Map<Long, Exercise> exercises) {
        List<ImportedSet> sets = journal.sets();
        // 겹치는데도 "새 회차로 추가"했던 일지. 글이 그때와 똑같을 때만 나오는 번호라 값이 달라졌거나 빠진 세트는 앱에서
        // 고치거나 지운 것이다 — 되살리지 않는다
        Map<Integer, WorkoutSet> added = find(sets, open, ImportedSet::addedId);
        if (!added.isEmpty()) {
            return known(added, open, IntStream.range(0, sets.size()).boxed().collect(Collectors.toSet()));
        }

        Map<Integer, WorkoutSet> own = find(sets, open, ImportedSet::clientSetId);
        if (!own.isEmpty() && (journal.numbered() || own.size() == sets.size()) && sameValues(own, sets, exercises)) {
            return known(own, open, own.keySet());
        }
        for (int k = 0; k < sets.get(0).ids().legacy().size(); k++) {
            int nth = k;
            Map<Integer, WorkoutSet> legacy = find(sets, open, set -> set.ids().legacy().get(nth));
            if (legacy.size() == sets.size() && sameValues(legacy, sets, exercises)) {
                return known(legacy, open, legacy.keySet());
            }
        }
        return null;
    }

    private static Placement known(Map<Integer, WorkoutSet> found, Map<UUID, WorkoutSet> open, Set<Integer> present) {
        found.values().forEach(set -> open.remove(set.getClientSetId()));
        int round = found.values().stream().mapToInt(WorkoutSet::getRoundNo).max().orElseThrow();
        return new Placement(round, Set.copyOf(present), false, null);
    }

    private static ImportConflict conflictOf(ImportedJournal journal, Map<UUID, WorkoutSet> open,
                                             Map<Long, Exercise> exercises) {
        boolean overlaps = journal.sets().stream().anyMatch(set -> open.containsKey(set.clientSetId())
                || set.ids().legacy().stream().anyMatch(open::containsKey));
        if (overlaps) {
            return ImportConflict.DIFFERENT;
        }
        return hasIdenticalRound(journal.sets(), open, exercises) ? ImportConflict.IDENTICAL : null;
    }

    /** 가져온 세트만 놓고 볼 때 이 일지와 종목·값·순서가 똑같은 회차가 있는지 */
    private static boolean hasIdenticalRound(List<ImportedSet> sets, Map<UUID, WorkoutSet> open,
                                             Map<Long, Exercise> exercises) {
        Map<Short, List<WorkoutSet>> imported = new TreeMap<>();
        open.values().stream()
                // 화면이 만든 번호는 버전 4, 가져오기의 고정 번호는 버전 5다
                .filter(set -> set.getClientSetId().version() == 5)
                .sorted((a, b) -> {
                    int byTime = a.getRecordedAt().compareTo(b.getRecordedAt());
                    return byTime != 0 ? byTime : a.getId().compareTo(b.getId());
                })
                .forEach(set -> imported.computeIfAbsent(set.getRoundNo(), key -> new ArrayList<>()).add(set));
        return imported.values().stream().anyMatch(round -> round.size() == sets.size()
                && IntStream.range(0, sets.size()).allMatch(i ->
                        round.get(i).getExerciseId().equals(sets.get(i).exerciseId())
                                && sameValue(round.get(i), sets.get(i), exercises)));
    }

    private static Map<Integer, WorkoutSet> find(List<ImportedSet> sets, Map<UUID, WorkoutSet> open,
                                                 Function<ImportedSet, UUID> idOf) {
        Map<Integer, WorkoutSet> found = new HashMap<>();
        for (int i = 0; i < sets.size(); i++) {
            WorkoutSet set = open.get(idOf.apply(sets.get(i)));
            if (set != null) {
                found.put(i, set);
            }
        }
        return found;
    }

    private static boolean sameValues(Map<Integer, WorkoutSet> found, List<ImportedSet> sets,
                                      Map<Long, Exercise> exercises) {
        return found.entrySet().stream()
                .allMatch(entry -> sameValue(entry.getValue(), sets.get(entry.getKey()), exercises));
    }

    /**
     * 저장된 세트가 이 세트를 넣은 것인지. 저장된 종목의 기록 방식으로 견준다 — 이번에 다른 종목으로 바꿔 골랐어도(예: 무게를
     * 받지 않는 맨몸 종목으로 넣었던 기록) 글이 같으면 같은 세트다.
     */
    private static boolean sameValue(WorkoutSet stored, ImportedSet set, Map<Long, Exercise> exercises) {
        MeasureType type = exercises.get(stored.getExerciseId()).getMeasureType();
        return sameNumber(stored.getWeightKg(), set.weightFor(type))
                && Objects.equals(stored.getReps(), set.repsFor(type))
                && Objects.equals(stored.getDurationSec(), set.durationFor(type))
                && stored.isWarmup() == set.warmup()
                && Objects.equals(stored.getTargetReps(), set.targetFor(type));
    }

    private static boolean sameNumber(BigDecimal a, BigDecimal b) {
        return a == null || b == null ? a == b : a.compareTo(b) == 0;
    }
}
