package com.fitness.backend.workout.service;

import com.fitness.backend.exercise.domain.Exercise;
import com.fitness.backend.exercise.domain.MeasureType;
import com.fitness.backend.workout.domain.WorkoutSet;
import com.fitness.backend.workout.web.WorkoutDtos.ImportConflict;
import com.fitness.backend.workout.web.WorkoutDtos.ImportedJournal;
import com.fitness.backend.workout.web.WorkoutDtos.ImportedSet;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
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
 *   <li>일지 번호 없이 만든 옛 고정 번호로 찾았다 → 그날의 다른 일지도 같은 번호가 나오므로, 모든 세트가 있고 값도 같고
 *       그 회차에 남는 세트가 없을 때만 그 일지로 본다. 일부만 같으면 줄여서 다시 보낸 것인지 다른 일지인지 알 수 없다.
 *       묻는다(D-30).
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
     * @param whole      {@code round}가 함께 넣은 일지들로 빠짐없이 설명된다({@link #wholeRounds})
     */
    record Placement(Integer round, Set<Integer> present, boolean useAddedId, ImportConflict conflict, boolean whole) {
    }

    /**
     * 일지와 짝지은 세트들.
     *
     * @param found   이 일지의 것으로 본 저장된 세트
     * @param present 넣지 않을 세트의 자리
     * @param certain 일지 번호나 "새 회차로 추가"한 글의 지문으로 찾았다. 아니면 번호 없이 이름과 값만 보고 찾은 것이다
     */
    private record Match(Collection<WorkoutSet> found, Set<Integer> present, boolean certain) {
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

        // 분명한 것부터 짝을 짓고 그 세트를 뺀다 — 옛 고정 번호는 그날 일지끼리 겹쳐서, 순서대로만 보면 오후 일지가 오전
        // 일지의 세트를 자기 것으로 잘못 찾는다
        Match[] matches = new Match[journals.size()];
        for (int j = 0; j < matches.length; j++) {
            matches[j] = findSame(journals.get(j), open, exercises);
            if (matches[j] != null) {
                matches[j].found().forEach(set -> open.remove(set.getClientSetId()));
            }
        }
        Set<Integer> partial = releasePartial(matches, open);
        Set<Integer> whole = wholeRounds(existing, matches, journals);

        // 번호 없는 일지끼리는 고정 번호가 겹친다 — 앞 일지가 쓸 번호도 이미 쓰는 것으로 본다
        Set<UUID> used = new HashSet<>(all);
        List<Placement> result = new ArrayList<>();
        for (int j = 0; j < matches.length; j++) {
            ImportedJournal journal = journals.get(j);
            if (matches[j] != null) {
                int round = matches[j].found().stream().mapToInt(WorkoutSet::getRoundNo).max().orElseThrow();
                result.add(new Placement(round, matches[j].present(), false, null, whole.contains(round)));
                continue;
            }
            boolean ownTaken = journal.sets().stream().anyMatch(set -> used.contains(set.clientSetId()));
            if (!ownTaken && !journal.skipped()) {
                journal.sets().forEach(set -> used.add(set.clientSetId()));
            }
            result.add(new Placement(null, Set.of(), ownTaken,
                    partial.contains(j) ? ImportConflict.PARTIAL : conflictOf(journal, open, exercises), false));
        }
        return result;
    }

    /**
     * 번호 없이 짝지은 일지 가운데 회차 하나를 통째로 설명하지 못하는 것을 푼다. 함께 넣은 일지들이 한 회차를 나눠 가지는
     * 것은 된다 — 회차가 없던 때는 그날 일지가 한 회차에 합쳐졌다. 하나를 풀면 그 세트가 다시 남아 다른 짝도 풀릴 수 있다.
     *
     * @return 푼 일지의 자리
     */
    private static Set<Integer> releasePartial(Match[] matches, Map<UUID, WorkoutSet> open) {
        Set<Integer> released = new HashSet<>();
        int before;
        do {
            before = released.size();
            for (int j = 0; j < matches.length; j++) {
                if (matches[j] != null && !matches[j].certain() && !coversRound(matches[j], open)) {
                    matches[j].found().forEach(set -> open.put(set.getClientSetId(), set));
                    matches[j] = null;
                    released.add(j);
                }
            }
        } while (released.size() > before);
        return released;
    }

    /** 찾은 세트가 한 회차에 모여 있고, 그 회차에 임자 없는 가져온 세트가 남지 않는지 */
    private static boolean coversRound(Match match, Map<UUID, WorkoutSet> open) {
        Set<Short> rounds = match.found().stream().map(WorkoutSet::getRoundNo).collect(Collectors.toSet());
        return rounds.size() == 1
                && open.values().stream().noneMatch(set -> set.isImported() && rounds.contains(set.getRoundNo()));
    }

    /**
     * 일지와 빈틈없이 대응하는 회차 — 가져온 세트마다 임자인 일지가 있고, 그 일지들도 세트가 모두 그 회차에만 있다. 이때만 그
     * 회차에 어느 일지들이 들어 있는지 다 안다고 할 수 있다.
     */
    private static Set<Integer> wholeRounds(List<WorkoutSet> existing, Match[] matches, List<ImportedJournal> journals) {
        Set<UUID> explained = new HashSet<>();
        for (int j = 0; j < matches.length; j++) {
            if (matches[j] != null && matches[j].found().size() == journals.get(j).sets().size()
                    && matches[j].found().stream().map(WorkoutSet::getRoundNo).distinct().count() == 1) {
                matches[j].found().forEach(set -> explained.add(set.getClientSetId()));
            }
        }
        return existing.stream().filter(WorkoutSet::isImported)
                .collect(Collectors.groupingBy(set -> (int) set.getRoundNo(),
                        Collectors.mapping(WorkoutSet::getClientSetId, Collectors.toSet())))
                .entrySet().stream()
                .filter(round -> explained.containsAll(round.getValue()))
                .map(Map.Entry::getKey)
                .collect(Collectors.toSet());
    }

    private static Match findSame(ImportedJournal journal, Map<UUID, WorkoutSet> open,
                                  Map<Long, Exercise> exercises) {
        List<ImportedSet> sets = journal.sets();
        // 겹치는데도 "새 회차로 추가"했던 일지. 글이 그때와 똑같을 때만 나오는 번호라 값이 달라졌거나 빠진 세트는 앱에서
        // 고치거나 지운 것이다 — 되살리지 않는다
        Map<Integer, WorkoutSet> added = find(sets, open, ImportedSet::addedId);
        if (!added.isEmpty()) {
            return new Match(added.values(), IntStream.range(0, sets.size()).boxed().collect(Collectors.toSet()), true);
        }

        Map<Integer, WorkoutSet> own = find(sets, open, ImportedSet::clientSetId);
        if (!own.isEmpty() && (journal.numbered() || own.size() == sets.size()) && sameValues(own, sets, exercises)) {
            return new Match(own.values(), own.keySet(), journal.numbered());
        }
        for (int k = 0; k < sets.get(0).ids().legacy().size(); k++) {
            int nth = k;
            Map<Integer, WorkoutSet> legacy = find(sets, open, set -> set.ids().legacy().get(nth));
            if (legacy.size() == sets.size() && sameValues(legacy, sets, exercises)) {
                return new Match(legacy.values(), legacy.keySet(), false);
            }
        }
        return null;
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
                .filter(WorkoutSet::isImported)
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
