package com.fitness.backend.workout.service;

import com.fitness.backend.exercise.domain.Exercise;
import com.fitness.backend.exercise.domain.MeasureType;
import com.fitness.backend.workout.domain.WorkoutSet;
import com.fitness.backend.workout.web.WorkoutDtos;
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
import java.util.function.IntFunction;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * 가져온 일지가 그날 기록의 어디에 놓이는지 정한다(「기록가져오기_설계서」 7장, 결정 기록 D-28). DB를 읽거나 쓰지 않는다.
 *
 * <p>전에 가져온 일지인지는 세트의 고정 번호로 찾고, 찾은 세트의 값이 글과 같은지 본다. 확실한 것부터 짝짓는다.
 * <ol>
 *   <li>원본 일지 번호로 찾았고 값이 모두 같다 → 그 일지다. 없는 세트만 그 회차에 이어 넣는다.
 *   <li>일지 번호 없이 만든 고정 번호로 찾았고 회차 하나와 통째로 같다 → 운동 시간까지 보고 짝짓는다({@link RoundTimeMatcher},
 *       D-31). 시간이 다르거나 어느 회차인지 알 수 없으면 묻는다.
 *   <li>일지 번호 없이 만든 고정 번호로 찾았는데 회차의 일부다 → 함께 넣은 일지들이 그 회차를 통째로 설명할 때만 그 일지들로 본다.
 *       일부만 같으면 줄여서 다시 보낸 것인지 다른 일지인지 알 수 없다. 묻는다(D-30).
 *   <li>찾았는데 값이 다르다 → 같은 날의 다른 일지인지, 어느 한쪽에서 고친 것인지 알 수 없다. 묻는다.
 *   <li>찾지 못했는데 똑같은 회차가 있다 → 같은 운동을 두 번 한 것인지, 원본에서 일지 번호가 밀린 것인지 알 수 없다. 묻는다.
 *   <li>그 밖에는 새 일지다. 다음 회차로 넣는다.
 * </ol>
 */
final class ImportPlanner {

    private ImportPlanner() {
    }

    /**
     * @param round      이어 넣을 회차. 새 회차로 넣어야 하면 null
     * @param present    이미 있어 넣지 않을 세트의 자리(0부터)
     * @param addedCopy  넣을 때 "새 회차로 추가" 번호의 몇 번째를 쓰는지 — {@code clientSetId}를 이미 다른 세트가 쓰고 있다.
     *                   그대로 쓸 수 있으면 null
     * @param conflict   사용자에게 물어야 하는 까닭. 아니면 null. 사용자가 "새 회차로 추가"를 고르면 나머지 값대로 넣는다
     * @param whole      {@code round}가 함께 넣은 일지들로 빠짐없이 설명된다({@link #wholeRounds})
     * @param timeKnown  {@code round}의 시간이 비어 있으면 이 일지의 시간으로 채워도 되는지
     */
    record Placement(Integer round, Set<Integer> present, Integer addedCopy, ImportConflict conflict, boolean whole,
                     boolean timeKnown) {
    }

    /**
     * 일지와 짝지은 세트들.
     *
     * @param found   이 일지의 것으로 본 저장된 세트
     * @param present 넣지 않을 세트의 자리
     * @param certain   회차의 다른 세트를 더 볼 것 없이 이 일지다 — 일지 번호로 찾았거나 회차와 통째로 같다. 아니면 번호 없이 이름과
     *                  값만 보고 찾은 회차의 일부다
     * @param timeKnown {@link Placement#timeKnown}
     */
    private record Match(Collection<WorkoutSet> found, Set<Integer> present, boolean certain, boolean timeKnown) {
    }

    /**
     * @param existing  그날 이미 있는 세트. 저장 순서대로
     * @param exercises {@code existing}의 종목들
     * @param minutesOf 회차의 운동 시간(분). 모르면 null
     * @return {@code journals}와 같은 순서
     */
    static List<Placement> plan(List<WorkoutSet> existing, Map<Long, Exercise> exercises,
                                List<ImportedJournal> journals, IntFunction<Integer> minutesOf) {
        Map<UUID, WorkoutSet> open = existing.stream()
                .collect(Collectors.toMap(WorkoutSet::getClientSetId, Function.identity()));
        Set<UUID> used = new HashSet<>(open.keySet());

        // 분명한 것부터 짝을 짓고 그 세트를 뺀다 — 일지 번호 없이 만든 고정 번호는 그날 일지끼리 겹쳐서, 순서대로만 보면 오후 일지가
        // 오전 일지의 세트를 자기 것으로 잘못 찾는다
        Match[] matches = new Match[journals.size()];
        ImportConflict[] conflicts = new ImportConflict[matches.length];
        for (int j = 0; j < matches.length; j++) {
            take(matches, j, findNumbered(journals.get(j), open, exercises), open);
        }
        Set<Integer> settled = matchWholeRounds(journals, matches, conflicts, open, exercises, minutesOf);
        for (int j = 0; j < matches.length; j++) {
            if (matches[j] == null && !settled.contains(j)) {
                take(matches, j, findPart(journals.get(j), open, exercises), open);
            }
        }
        releasePartial(matches, open).forEach(j -> conflicts[j] = ImportConflict.PARTIAL);
        Set<Integer> whole = wholeRounds(existing, matches, journals);

        List<Placement> result = new ArrayList<>();
        for (int j = 0; j < matches.length; j++) {
            ImportedJournal journal = journals.get(j);
            if (matches[j] != null) {
                int round = matches[j].found().stream().mapToInt(WorkoutSet::getRoundNo).max().orElseThrow();
                result.add(new Placement(round, matches[j].present(), null, null, whole.contains(round),
                        matches[j].timeKnown()));
                continue;
            }
            Integer copy = freeCopy(journal, used);
            if (!journal.skipped()) {
                journal.sets().forEach(set -> used.add(set.idToSave(copy)));
            }
            result.add(new Placement(null, Set.of(), copy,
                    conflicts[j] != null ? conflicts[j] : conflictOf(journal, open, exercises), false, true));
        }
        return result;
    }

    private static void take(Match[] matches, int j, Match match, Map<UUID, WorkoutSet> open) {
        if (match != null) {
            matches[j] = match;
            match.found().forEach(set -> open.remove(set.getClientSetId()));
        }
    }

    /**
     * 새 회차로 넣을 때 쓸 고정 번호. 제 번호를 아무도 쓰지 않으면 그것(null), 쓰고 있으면 "새 회차로 추가" 번호다. 번호 없는 똑같은
     * 일지는 여럿일 수 있어 비어 있는 첫 번째를 쓴다.
     */
    private static Integer freeCopy(ImportedJournal journal, Set<UUID> used) {
        if (journal.sets().stream().noneMatch(set -> used.contains(set.clientSetId()))) {
            return null;
        }
        return journal.numbered() ? 0 : IntStream.iterate(0, copy -> copy + 1)
                .filter(copy -> journal.sets().stream().noneMatch(set -> used.contains(set.idToSave(copy))))
                .findFirst().orElseThrow();
    }

    /**
     * 일지 번호 없이 만든 고정 번호로 찾은 회차가 일지와 통째로 같은 것을 운동 시간까지 보고 짝짓는다.
     *
     * @return 통째로 같은 회차가 있던 일지의 자리. 짝짓지 못했으면 묻거나 새 회차로 넣는다
     */
    private static Set<Integer> matchWholeRounds(List<ImportedJournal> journals, Match[] matches,
                                                 ImportConflict[] conflicts, Map<UUID, WorkoutSet> open,
                                                 Map<Long, Exercise> exercises, IntFunction<Integer> minutesOf) {
        Map<Integer, Map<Integer, Match>> candidates = new TreeMap<>();
        for (int j = 0; j < matches.length; j++) {
            if (matches[j] == null) {
                Map<Integer, Match> rounds = findWhole(journals.get(j), open, exercises);
                if (!rounds.isEmpty()) {
                    candidates.put(j, rounds);
                }
            }
        }
        Map<Integer, Set<Integer>> rounds = new TreeMap<>();
        candidates.forEach((j, found) -> rounds.put(j, found.keySet()));
        RoundTimeMatcher matcher = new RoundTimeMatcher(journals, rounds, minutesOf);
        matcher.pairs().forEach((j, pair) -> {
            Match match = candidates.get(j).get(pair.round());
            take(matches, j, new Match(match.found(), match.present(), true, pair.timeKnown()), open);
        });
        matcher.conflicts().forEach((j, conflict) -> conflicts[j] = conflict);
        return candidates.keySet();
    }

    /**
     * 회차의 일부와 짝지은 일지 가운데, 다른 일지와 함께도 그 회차를 통째로 설명하지 못하는 것을 푼다. 함께 넣은 일지들이 한 회차를 나눠 가지는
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

    /** 원본 일지 번호로 찾는다. 번호가 없으면 null */
    private static Match findNumbered(ImportedJournal journal, Map<UUID, WorkoutSet> open,
                                      Map<Long, Exercise> exercises) {
        if (!journal.numbered()) {
            return null;
        }
        Match added = findAdded(journal, 0, open);
        if (added != null) {
            return added;
        }
        Map<Integer, WorkoutSet> own = find(journal.sets(), open, ImportedSet::clientSetId);
        return own.isEmpty() || !sameValues(own, journal.sets(), exercises) ? null
                : new Match(own.values(), own.keySet(), true, true);
    }

    /**
     * 겹치는데도 "새 회차로 추가"했던 일지. 글이 그때와 똑같을 때만 나오는 번호라 값이 달라졌거나 빠진 세트는 앱에서 고치거나 지운
     * 것이다 — 되살리지 않는다.
     */
    private static Match findAdded(ImportedJournal journal, int copy, Map<UUID, WorkoutSet> open) {
        Map<Integer, WorkoutSet> added = find(journal.sets(), open, set -> set.idToSave(copy));
        return added.isEmpty() ? null : new Match(added.values(),
                IntStream.range(0, journal.sets().size()).boxed().collect(Collectors.toSet()), true, true);
    }

    /** 일지 번호 없이 만든 고정 번호로 찾은, 일지와 통째로 같은 회차들. 회차 → 짝 */
    private static Map<Integer, Match> findWhole(ImportedJournal journal, Map<UUID, WorkoutSet> open,
                                                 Map<Long, Exercise> exercises) {
        List<Match> found = new ArrayList<>(findUnnumbered(journal, open, exercises));
        if (!journal.numbered() && !open.isEmpty()) {
            IntStream.range(0, WorkoutDtos.MAX_ROUND).mapToObj(copy -> findAdded(journal, copy, open))
                    .filter(Objects::nonNull).forEach(found::add);
        }
        Map<Integer, Match> byRound = new TreeMap<>();
        for (Match match : found) {
            Set<UUID> ids = match.found().stream().map(WorkoutSet::getClientSetId).collect(Collectors.toSet());
            Set<Integer> rounds = match.found().stream().map(set -> (int) set.getRoundNo()).collect(Collectors.toSet());
            boolean alone = rounds.size() == 1 && open.values().stream().noneMatch(set -> set.isImported()
                    && rounds.contains((int) set.getRoundNo()) && !ids.contains(set.getClientSetId()));
            if (alone) {
                byRound.putIfAbsent(rounds.iterator().next(), match);
            }
        }
        return byRound;
    }

    /** 회차가 없던 때 다른 일지와 한 회차에 합쳐진 기록 */
    private static Match findPart(ImportedJournal journal, Map<UUID, WorkoutSet> open, Map<Long, Exercise> exercises) {
        return findUnnumbered(journal, open, exercises).stream().findFirst().orElse(null);
    }

    /** 일지 번호 없이 만든 고정 번호로 모든 세트를 찾았고 값도 같은 것들 */
    private static List<Match> findUnnumbered(ImportedJournal journal, Map<UUID, WorkoutSet> open,
                                              Map<Long, Exercise> exercises) {
        List<ImportedSet> sets = journal.sets();
        List<Match> result = new ArrayList<>();
        for (int k = 0; k < sets.get(0).ids().unnumbered().size(); k++) {
            int nth = k;
            Map<Integer, WorkoutSet> found = find(sets, open, set -> set.ids().unnumbered().get(nth));
            if (found.size() == sets.size() && sameValues(found, sets, exercises)) {
                result.add(new Match(found.values(), found.keySet(), false, true));
            }
        }
        return result;
    }

    private static ImportConflict conflictOf(ImportedJournal journal, Map<UUID, WorkoutSet> open,
                                             Map<Long, Exercise> exercises) {
        boolean overlaps = journal.sets().stream().anyMatch(set -> open.containsKey(set.clientSetId())
                || set.ids().unnumbered().stream().anyMatch(open::containsKey));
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
