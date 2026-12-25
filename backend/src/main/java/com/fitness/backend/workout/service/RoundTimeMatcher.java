package com.fitness.backend.workout.service;

import com.fitness.backend.workout.web.WorkoutDtos.ImportChoice;
import com.fitness.backend.workout.web.WorkoutDtos.ImportConflict;
import com.fitness.backend.workout.web.WorkoutDtos.ImportedJournal;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.IntFunction;
import java.util.function.IntPredicate;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * 세트가 통째로 같은 일지와 회차를 운동 시간으로 짝짓는다(결정 기록 D-31).
 *
 * <p>일지 번호 없이 만든 고정 번호는 세트가 같은 다른 일지에서도 똑같이 나와, 똑같은 회차가 여럿이거나 시간만 다른 일지가 오면
 * 고정 번호로는 가릴 수 없다. 확실한 것부터 짝짓고, 끝내 알 수 없으면 묻는다.
 * <ol>
 *   <li>시간이 같은 회차.
 *   <li>글에 시간이 없는 일지는 시간을 모르는 회차, 없으면 남은 회차. 바뀌는 것이 없어 어느 것이든 상관없다.
 *   <li>시간을 모르는 회차가 처음부터 하나뿐이고 그것을 바라는 일지도 하나면 그 회차다. 비어 있던 시간을 채운다.
 *   <li>남은 일지는 묻는다 — 시간을 모르는 회차가 있으면 어느 것인지 알 수 없고({@code UNCLEAR}), 다른 시간의 회차만 있으면 다른
 *       일지일 수 있다({@code TIME}).
 * </ol>
 * 후보가 다른 일지와 모두 짝지어졌으면 묻지 않고 새 일지로 본다.
 */
final class RoundTimeMatcher {

    /** @param timeKnown 회차의 시간이 비어 있으면 이 일지의 시간으로 채워도 되는지 */
    record Pair(int round, boolean timeKnown) {
    }

    private final List<ImportedJournal> journals;
    private final IntFunction<Integer> minutesOf;
    /** 아직 짝짓지 못한 일지의 자리 → 아직 남은 후보 회차 */
    private final Map<Integer, TreeSet<Integer>> waiting = new TreeMap<>();
    private final Map<Integer, Pair> pairs = new TreeMap<>();
    private final Map<Integer, ImportConflict> conflicts = new TreeMap<>();

    /**
     * @param candidates 일지의 자리 → 그 일지와 세트가 통째로 같은 회차들
     * @param minutesOf  회차의 운동 시간(분). 모르면 null
     */
    RoundTimeMatcher(List<ImportedJournal> journals, Map<Integer, ? extends Collection<Integer>> candidates,
                     IntFunction<Integer> minutesOf) {
        this.journals = journals;
        this.minutesOf = minutesOf;
        candidates.forEach((j, rounds) -> waiting.put(j, new TreeSet<>(rounds)));
        match();
    }

    /** 짝지은 일지의 자리 → 회차 */
    Map<Integer, Pair> pairs() {
        return pairs;
    }

    /** 물어야 하는 일지의 자리 → 까닭 */
    Map<Integer, ImportConflict> conflicts() {
        return conflicts;
    }

    private void match() {
        for (int j : left(true)) {
            pairFirst(j, round -> journals.get(j).minutes().equals(minutesOf.apply(round)));
        }
        // 시간을 모르는 회차가 둘이면 시간 없는 일지가 하나를 차지해도 남은 것이 이 일지의 것인지 알 수 없다. 그래서 먼저 센다
        Set<Integer> onlyBlank = left(true).stream()
                .filter(j -> waiting.get(j).stream().filter(this::blank).count() == 1)
                .collect(Collectors.toSet());
        for (int j : left(false)) {
            pairFirst(j, this::blank);
        }
        for (int j : left(false)) {
            pairFirst(j, round -> true);
        }
        pairOnlyBlanks(onlyBlank, j -> true);
        // 물었더니 새 회차라고 답한 일지를 빼면 하나씩만 남을 수 있다
        pairOnlyBlanks(onlyBlank, j -> !answeredNew(j));

        for (int j : left(true)) {
            if (journals.get(j).skipped()) {
                pairFirst(j, this::blank);
            }
        }
        for (int j : left(true)) {
            if (!journals.get(j).skipped() && !answersRepeat(j) && !waiting.get(j).isEmpty()) {
                conflicts.put(j, waiting.get(j).stream().anyMatch(this::blank) ? ImportConflict.UNCLEAR
                        : ImportConflict.TIME);
            }
        }
        // 한 글에서 되풀이되어 "새 회차로 추가"를 고른 일지는 또 묻지 않는다. 시간을 모르는 회차가 남아 있으면 그것이 이 일지일 수
        // 있으므로 늘리지 않는다. 그런 회차가 하나뿐이면 누가 차지해도 글에 있는 시간이 하나씩 놓이므로 채우고, 여럿이면 두 번째에
        // 넣어도 알 수 없으므로 비워 둔다
        for (int j : left(true)) {
            if (answersRepeat(j)) {
                pairFirst(j, this::blank, onlyBlank.contains(j));
            }
        }
    }

    /** 아직 짝짓지 못한 일지. 건너뛰기로 한 것이 넣을 일지의 회차를 먼저 차지하지 않게 뒤에 둔다 */
    private List<Integer> left(boolean timed) {
        return waiting.keySet().stream()
                .filter(j -> journals.get(j).timed() == timed)
                .sorted(Comparator.comparing(j -> journals.get(j).skipped()))
                .toList();
    }

    private boolean blank(int round) {
        return minutesOf.apply(round) == null;
    }

    private void pairFirst(int j, IntPredicate which) {
        pairFirst(j, which, false);
    }

    private void pairFirst(int j, IntPredicate which, boolean timeKnown) {
        waiting.get(j).stream().filter(which::test).findFirst().ifPresent(round -> pair(j, round, timeKnown));
    }

    /** 시간을 모르는 회차가 하나뿐인 일지에게, {@code among} 가운데 그 회차를 바라는 다른 일지가 없으면 짝지어 준다 */
    private void pairOnlyBlanks(Set<Integer> onlyBlank, IntPredicate among) {
        List<Integer> pool = left(true).stream().filter(among::test).toList();
        for (int j : pool) {
            if (onlyBlank.contains(j)) {
                pairFirst(j, round -> blank(round) && pool.stream()
                        .noneMatch(k -> k != j && waiting.containsKey(k) && waiting.get(k).contains(round)), true);
            }
        }
    }

    private void pair(int j, int round, boolean timeKnown) {
        pairs.put(j, new Pair(round, timeKnown));
        waiting.remove(j);
        waiting.values().forEach(rounds -> rounds.remove(round));
    }

    /** 이 일지의 답이 전에 가져온 기록이 아니라 한 글 안의 되풀이를 두고 한 것인지 — 번호 없는 일지가 앞에 또 있다 */
    private boolean answersRepeat(int j) {
        return !journals.get(j).numbered() && IntStream.range(0, j).anyMatch(k -> !journals.get(k).numbered());
    }

    private boolean answeredNew(int j) {
        return journals.get(j).choice() == ImportChoice.ADD && !answersRepeat(j);
    }
}
