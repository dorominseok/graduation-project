package com.fitness.backend.routine.service;

import com.fitness.backend.analysis.domain.RecoveryEvaluation;
import com.fitness.backend.analysis.service.TrainingTimes;
import com.fitness.backend.analysis.domain.BalanceSide;
import com.fitness.backend.analysis.domain.BalanceVerdict;
import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.service.AnalysisService;
import com.fitness.backend.analysis.web.AnalysisDtos.BalanceResponse;
import com.fitness.backend.analysis.web.AnalysisDtos.ChildResponse;
import com.fitness.backend.analysis.web.AnalysisDtos.MuscleVolumeResponse;
import com.fitness.backend.analysis.web.AnalysisDtos.PairResponse;
import com.fitness.backend.common.config.AnalysisProperties;
import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import com.fitness.backend.exercise.domain.Exercise;
import com.fitness.backend.exercise.repository.ExerciseRepository;
import com.fitness.backend.exercise.repository.UserFavoriteExerciseRepository;
import com.fitness.backend.routine.RoutineProperties;
import com.fitness.backend.routine.domain.CandidatePicker;
import com.fitness.backend.routine.domain.ExerciseOption;
import com.fitness.backend.routine.domain.MuscleState;
import com.fitness.backend.routine.domain.PlannedItem;
import com.fitness.backend.routine.domain.RepRange;
import com.fitness.backend.routine.domain.Routine;
import com.fitness.backend.routine.domain.RoutineCheck;
import com.fitness.backend.routine.domain.RoutineCheck.Imbalance;
import com.fitness.backend.routine.domain.RoutineEnums.Author;
import com.fitness.backend.routine.domain.RoutineEnums.FallbackReason;
import com.fitness.backend.routine.domain.RoutineItem;
import com.fitness.backend.routine.domain.RoutinePolicy;
import com.fitness.backend.routine.domain.RoutineReason;
import com.fitness.backend.routine.domain.RoutineSlot;
import com.fitness.backend.routine.domain.RuleComposer;
import com.fitness.backend.routine.domain.SlotPlanner;
import com.fitness.backend.routine.llm.LlmRoutineComposer;
import com.fitness.backend.routine.llm.LlmRoutineComposer.Attempt;
import com.fitness.backend.routine.llm.LlmRoutineComposer.Composition;
import com.fitness.backend.routine.llm.LlmRoutineRequest;
import com.fitness.backend.routine.repository.ExerciseDaysRow;
import com.fitness.backend.routine.repository.LastTrainedRow;
import com.fitness.backend.routine.repository.RoutineItemRepository;
import com.fitness.backend.routine.repository.RoutineRepository;
import com.fitness.backend.routine.repository.TrainingHistoryRepository;
import com.fitness.backend.routine.web.RoutineDtos.AlternativeResponse;
import com.fitness.backend.routine.web.RoutineDtos.CreateResult;
import com.fitness.backend.routine.web.RoutineDtos.FeedbackRequest;
import com.fitness.backend.routine.web.RoutineDtos.FeedbackState;
import com.fitness.backend.routine.web.RoutineDtos.RoutineItemResponse;
import com.fitness.backend.routine.web.RoutineDtos.RoutineResponse;
import com.fitness.backend.routine.web.RoutineDtos.UpdateItemRequest;
import com.fitness.backend.workout.domain.WorkoutSession;
import com.fitness.backend.workout.repository.WorkoutSessionRepository;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 오늘의 루틴.
 *
 * <p>규칙은 {@code routine.domain}의 순수 계산이 맡고, 여기서는 분석 결과와 기록을 읽어 넘기고
 * 결과를 저장한다. 부위·세트는 늘 규칙이 정하고, 종목·순서·설명은 LLM이 켜져 있으면 LLM이,
 * 꺼져 있거나 실패하면 규칙이 고른다.
 */
@Service
@Transactional(readOnly = true)
public class RoutineService {

    private static final Logger log = LoggerFactory.getLogger(RoutineService.class);

    /** 교체 후보는 이만큼만 보인다 */
    private static final int MAX_ALTERNATIVES = 10;

    private final RoutineRepository routineRepository;
    private final RoutineItemRepository itemRepository;
    private final TrainingHistoryRepository historyRepository;
    private final ExerciseRepository exerciseRepository;
    private final UserFavoriteExerciseRepository favoriteRepository;
    private final WorkoutSessionRepository sessionRepository;
    private final AnalysisService analysisService;
    private final TrainingTimes trainingTimes;
    private final AnalysisProperties analysisProperties;
    private final RoutineProperties properties;
    /** {@code app.llm.enabled=true}일 때만 있다 */
    private final Optional<LlmRoutineComposer> llm;
    private final TransactionTemplate transactions;
    private final Clock clock;

    public RoutineService(RoutineRepository routineRepository,
                          RoutineItemRepository itemRepository,
                          TrainingHistoryRepository historyRepository,
                          ExerciseRepository exerciseRepository,
                          UserFavoriteExerciseRepository favoriteRepository,
                          WorkoutSessionRepository sessionRepository,
                          AnalysisService analysisService,
                          TrainingTimes trainingTimes,
                          AnalysisProperties analysisProperties,
                          RoutineProperties properties,
                          Optional<LlmRoutineComposer> llm,
                          TransactionTemplate transactions,
                          Clock clock) {
        this.routineRepository = routineRepository;
        this.itemRepository = itemRepository;
        this.historyRepository = historyRepository;
        this.exerciseRepository = exerciseRepository;
        this.favoriteRepository = favoriteRepository;
        this.sessionRepository = sessionRepository;
        this.analysisService = analysisService;
        this.trainingTimes = trainingTimes;
        this.analysisProperties = analysisProperties;
        this.properties = properties;
        this.llm = llm;
        this.transactions = transactions;
        this.clock = clock;
    }

    // ── 만들기

    /**
     * 오늘 루틴. 이미 있으면 그 루틴을 준다 — 하루에 하나이고 다시 만들기는 없다.
     *
     * <p>판정은 기준일 어제로 본다. 오늘 체크한 세트가 오늘 루틴의 근거를 흔들지 않게.
     * 회복 제외만 오늘 기록까지 본다 — 오늘 이미 한 부위는 빠져야 한다.
     *
     * <p>트랜잭션은 저장할 때만 연다. LLM 호출(재요청까지 하면 수 초)이 DB 연결을 붙잡지 않게 —
     * 읽기는 각자 짧은 읽기 트랜잭션이고, 저장은 한 트랜잭션이다. SUPPORTS라 이미 열린 트랜잭션이
     * 있으면(테스트) 거기에 붙는다.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public CreateResult createToday(Long userId) {
        LocalDate today = LocalDate.now(clock);
        Optional<Routine> existing = routineRepository.findByUserIdAndRoutineDate(userId, today);
        if (existing.isPresent()) {
            return new CreateResult(toResponse(existing.get()), false);
        }

        LocalDate referenceDate = today.minusDays(1);
        RoutinePolicy policy = policy();
        Planning planning = plan(userId, today, policy);
        SlotPlanner.Plan plan = planning.plan();
        List<Imbalance> imbalances = planning.imbalances();
        List<RoutineSlot> slots = plan.slots();
        // 왜 오늘 이 부위인지는 규칙이 쓴다 — LLM이 켜져 있어도. LLM의 설명은 종목을 그렇게 고른 이유뿐이다
        String reason = RoutineReason.of(plan, imbalances, today, policy);

        Map<Long, Exercise> exercises = exercisesFor(userId);
        Map<MuscleGroup, List<ExerciseOption>> candidates = candidates(userId, today, slots, exercises);
        LlmRoutineRequest.Today todayWhy = RoutineReason.brief(plan, imbalances)
                .map(why -> new LlmRoutineRequest.Today(plan.basis().bundle().orElseThrow().label(), why))
                .orElse(null);
        Composition composition = compose(slots, candidates, exercises, todayWhy);
        List<String> failures = RoutineCheck.check(slots, composition.items(), imbalances,
                candidateIds(candidates), policy);

        return transactions.execute(status ->
                save(userId, today, referenceDate, slots, exercises, composition, reason, failures));
    }

    /**
     * 종목·순서·설명. LLM이 켜져 있으면 LLM이 고르고, 검증 실패·호출 실패면 안에서 규칙으로 간다.
     * 꺼져 있으면 부르지 않는다({@code LLM_DISABLED}).
     */
    private Composition compose(List<RoutineSlot> slots, Map<MuscleGroup, List<ExerciseOption>> candidates,
                                Map<Long, Exercise> exercises, LlmRoutineRequest.Today today) {
        if (llm.isEmpty()) {
            List<PlannedItem> items = RuleComposer.compose(slots, candidates);
            return new Composition(items, RuleComposer.comment(items), Author.RULE, Author.RULE,
                    FallbackReason.LLM_DISABLED, List.of());
        }
        Map<Long, String> names = exercises.values().stream()
                .collect(Collectors.toMap(Exercise::getId, Exercise::getNameKo));
        Composition result = llm.get().compose(slots, candidates, names, today);
        if (result.fallbackReason() != null) {
            // 운영에서 폴백이 얼마나 나는지 본다. 사용자 기록은 남기지 않고 사유만
            log.warn("루틴 LLM 폴백 {} — 시도 {}회, {}", result.fallbackReason(), result.llmAttempts(),
                    result.attempts().stream().map(RoutineService::describe).toList());
        }
        return result;
    }

    private static String describe(Attempt attempt) {
        return attempt.error() != null ? attempt.error()
                : attempt.failures().stream().map(f -> f.code()).distinct().toList() + " " + attempt.latencyMs() + "ms";
    }

    private CreateResult save(Long userId, LocalDate today, LocalDate referenceDate, List<RoutineSlot> slots,
                              Map<Long, Exercise> exercises, Composition composition, String reason,
                              List<String> failures) {
        int inserted = routineRepository.insertIfAbsent(userId, today, referenceDate,
                composition.generatedBy().name(), composition.llmAttempts(),
                composition.fallbackReason() == null ? null : composition.fallbackReason().name(),
                composition.comment(), composition.commentBy().name(), reason,
                failures.isEmpty(), failures.isEmpty() ? null : String.join(",", failures));
        Routine routine = routineRepository.findByUserIdAndRoutineDate(userId, today)
                .orElseThrow(() -> new IllegalStateException("방금 만든 루틴이 없다"));
        if (inserted == 0) {
            // 동시에 들어온 다른 요청이 먼저 만들었다. 그 루틴을 준다
            return new CreateResult(toResponse(routine), false);
        }

        List<PlannedItem> items = composition.items();
        Set<Long> doneBefore = new HashSet<>(historyRepository.exercisesDoneBefore(userId, today));
        Map<MuscleGroup, RoutineSlot> slotByMuscle = slots.stream()
                .collect(Collectors.toMap(RoutineSlot::muscle, Function.identity()));
        List<RoutineItem> saved = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            PlannedItem item = items.get(i);
            Exercise exercise = exercises.get(item.exerciseId());
            RoutineSlot slot = slotByMuscle.get(item.muscle());
            saved.add(RoutineItem.plan(routine.getId(), i + 1, item.muscle(), item.exerciseId(), item.sets(),
                    RepRange.of(exercise.getMeasureType()), !doneBefore.contains(item.exerciseId()),
                    slot.weeklySets(), slot.verdict()));
        }
        itemRepository.saveAll(saved);
        linkDay(userId, today, routine.getId());
        return new CreateResult(toResponse(routine), true);
    }

    /** 그날 묶음·부위·세트와 그때 본 불균형 */
    private record Planning(SlotPlanner.Plan plan, List<Imbalance> imbalances) {
    }

    /**
     * 그날 부위·세트를 정한다 — 종목은 고르지 않는다. 판정은 기준일 어제로, 회복 제외는 오늘 기록까지 본다.
     */
    private Planning plan(Long userId, LocalDate today, RoutinePolicy policy) {
        LocalDate referenceDate = today.minusDays(1);
        MuscleVolumeResponse volume = analysisService.muscleVolume(userId, null, referenceDate);
        BalanceResponse balance = analysisService.balance(userId, null, referenceDate);

        List<Imbalance> imbalances = imbalances(balance);
        Set<MuscleGroup> lesser = RoutineCheck.lesserOnly(imbalances);
        Set<MuscleGroup> bigger = RoutineCheck.biggerOnly(imbalances);
        Map<MuscleGroup, LocalDate> lastTrained = lastTrained(userId, today);
        // 피로가 기준(30%) 이상 남은 부위 — 회복 지도와 같은 함수로 지금 시각에 정한다(결정 기록 D-27)
        OffsetDateTime now = OffsetDateTime.now(clock);
        Map<MuscleGroup, TrainingTimes.Recent> recent = trainingTimes.recent(userId, now, policy.recoveryHours());
        List<MuscleState> states = volume.tiers().stream()
                .flatMap(tier -> tier.children().stream())
                .map((ChildResponse c) -> new MuscleState(c.key(), c.weeklySets(), c.verdict(),
                        lastTrained.get(c.key()), lesser.contains(c.key()), bigger.contains(c.key()),
                        recent.containsKey(c.key()) && RecoveryEvaluation.recovering(recent.get(c.key()).trainedAt(),
                                now, policy.recoveryHours(), policy.recoveryThresholdPct())))
                .toList();
        SlotPlanner.Plan plan = SlotPlanner.decide(states, volume.frequency().daysPerWeek(), today, policy);
        return new Planning(plan, imbalances);
    }

    /** 불균형인 쌍마다 (적은 쪽, 많은 쪽). 판정 불가(양쪽 0)는 넣지 않는다 */
    private static List<Imbalance> imbalances(BalanceResponse balance) {
        List<Imbalance> result = new ArrayList<>();
        for (PairResponse pair : balance.pairs()) {
            if (pair.verdict() != BalanceVerdict.IMBALANCED || pair.biggerSide() == null) {
                continue;
            }
            BalanceSide bigger = pair.biggerSide();
            BalanceSide smaller = bigger == pair.key().left() ? pair.key().right() : pair.key().left();
            result.add(new Imbalance(smaller, bigger));
        }
        return result;
    }

    /** 주동근별 마지막 운동일을 판정 부위로 접는다. 등은 넷이라 가장 늦은 날을 쓴다 */
    private Map<MuscleGroup, LocalDate> lastTrained(Long userId, LocalDate today) {
        Map<MuscleGroup, LocalDate> result = new EnumMap<>(MuscleGroup.class);
        for (LastTrainedRow row : historyRepository.lastTrained(userId, today)) {
            MuscleGroup.of(row.primaryMuscle(), row.deltRegion()).ifPresent(group ->
                    result.merge(group, row.lastDate(), (a, b) -> a.isAfter(b) ? a : b));
        }
        return result;
    }


    /** 슬롯마다 후보. 종목 전부를 한 번 읽어 판정 부위로 나눈다 */
    private Map<MuscleGroup, List<ExerciseOption>> candidates(Long userId, LocalDate today, List<RoutineSlot> slots,
                                                             Map<Long, Exercise> exercises) {
        Set<Long> favorites = new HashSet<>(favoriteRepository.findExerciseIdsByUserId(userId));
        Map<Long, Integer> recent = recentDays(userId, today);
        Set<Long> doneBefore = new HashSet<>(historyRepository.exercisesDoneBefore(userId, today));

        Map<MuscleGroup, List<ExerciseOption>> pools = new EnumMap<>(MuscleGroup.class);
        // 내 종목은 후보에 넣지 않는다 — 규칙과 LLM은 다듬어 둔 기본 종목을 전제로 짠다(「내종목_설계서」 결정 8).
        // 기록·즐겨찾기에 내 종목이 있어도 마찬가지다
        for (Exercise e : exercises.values()) {
            if (e.isCustom()) {
                continue;
            }
            MuscleGroup.of(e.getPrimaryMuscle(), e.getDeltRegion()).ifPresent(group ->
                    pools.computeIfAbsent(group, g -> new ArrayList<>()).add(new ExerciseOption(
                            e.getId(), e.getGroupName(), e.getEquipment(), favorites.contains(e.getId()),
                            recent.getOrDefault(e.getId(), 0), !doneBefore.contains(e.getId()),
                            e.getStarterRank() == null ? null : e.getStarterRank().intValue(),
                            e.getCommonRank() == null ? null : e.getCommonRank().intValue())));
        }

        Map<MuscleGroup, List<ExerciseOption>> result = new EnumMap<>(MuscleGroup.class);
        for (RoutineSlot slot : slots) {
            result.put(slot.muscle(), CandidatePicker.pick(pools.getOrDefault(slot.muscle(), List.of()),
                    properties.candidatesPerMuscle(), properties.historyMaxCandidates()));
        }
        return result;
    }

    private Map<Long, Integer> recentDays(Long userId, LocalDate today) {
        LocalDate from = today.minusWeeks(properties.historyWeeks()).plusDays(1);
        return historyRepository.exerciseDays(userId, from, today).stream()
                .collect(Collectors.toMap(ExerciseDaysRow::exerciseId, r -> (int) r.count()));
    }

    private static Map<MuscleGroup, Set<Long>> candidateIds(Map<MuscleGroup, List<ExerciseOption>> candidates) {
        Map<MuscleGroup, Set<Long>> result = new EnumMap<>(MuscleGroup.class);
        candidates.forEach((muscle, options) ->
                result.put(muscle, options.stream().map(ExerciseOption::id).collect(Collectors.toSet())));
        return result;
    }

    /** 그날 기록을 열어 루틴을 잇는다. 하루 기록은 하루에 하나라 날짜로 찾는다 */
    private void linkDay(Long userId, LocalDate today, Long routineId) {
        sessionRepository.insertIfAbsent(userId, today);
        WorkoutSession day = sessionRepository.findByUserIdAndPerformedOn(userId, today)
                .orElseThrow(() -> new IllegalStateException("방금 연 기록이 없다"));
        day.linkRoutine(routineId);
    }

    // ── 읽기

    public Optional<RoutineResponse> today(Long userId) {
        return routineRepository.findByUserIdAndRoutineDate(userId, LocalDate.now(clock)).map(this::toResponse);
    }

    public RoutineResponse get(Long userId, Long routineId) {
        return toResponse(mustFind(userId, routineId));
    }

    /**
     * 만족도를 물을 지난 루틴. 오늘 루틴은 홈 카드가 따로 묻는다.
     *
     * <p>최근 며칠 안에서 <b>루틴 부위를 체크한 가장 최근 루틴 하나</b>만 본다. 그 루틴에 이미 답했거나
     * 건너뛰었으면 더 오래된 루틴은 묻지 않는다 — 여러 날을 밀린 숙제처럼 연달아 묻지 않게.
     */
    public Optional<RoutineResponse> feedbackPending(Long userId) {
        LocalDate today = LocalDate.now(clock);
        Map<Long, Exercise> exercises = exercisesFor(userId);
        for (Routine routine : routineRepository.findRecent(
                userId, today.minusDays(properties.feedbackLookbackDays()), today)) {
            List<RoutineItem> items = itemRepository.findByRoutineIdOrderByPositionAsc(routine.getId());
            if (!trainedRoutineMuscle(userId, routine.getRoutineDate(), items, exercises)) {
                continue;
            }
            return routine.feedbackClosed() ? Optional.empty() : Optional.of(toResponse(routine, items, exercises));
        }
        return Optional.empty();
    }

    /** 교체 후보 — 같은 부위에서 기구가 다른 종목 먼저, 그다음 자주 한 순, 입문 대표 종목 순 */
    public List<AlternativeResponse> alternatives(Long userId, Long routineId, Long itemId) {
        Routine routine = mustFind(userId, routineId);
        RoutineItem item = mustFindItem(routine, itemId);
        Map<Long, Exercise> exercises = exercisesFor(userId);
        Exercise current = exercises.get(item.getExerciseId());
        Set<Long> inRoutine = itemRepository.findByRoutineIdOrderByPositionAsc(routine.getId()).stream()
                .filter(i -> !i.isRemoved())
                .map(RoutineItem::getExerciseId)
                .collect(Collectors.toSet());
        Map<Long, Integer> recent = recentDays(userId, routine.getRoutineDate());
        Set<Long> doneBefore = new HashSet<>(historyRepository.exercisesDoneBefore(userId, routine.getRoutineDate()));

        return exercises.values().stream()
                .filter(e -> !e.isCustom()) // 내 종목은 루틴에 넣지 않는다(후보와 같은 이유)
                .filter(e -> MuscleGroup.of(e.getPrimaryMuscle(), e.getDeltRegion())
                        .map(g -> g == item.getMuscleGroup()).orElse(false))
                .filter(e -> !inRoutine.contains(e.getId()))
                .sorted(Comparator
                        .comparing((Exercise e) -> e.getEquipment() == current.getEquipment())
                        .thenComparing(e -> recent.getOrDefault(e.getId(), 0), Comparator.reverseOrder())
                        .thenComparing(Exercise::getStarterRank, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Exercise::getCommonRank, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Exercise::getId))
                .limit(MAX_ALTERNATIVES)
                .map(e -> new AlternativeResponse(e.getId(), e.getNameKo(), e.getNameEn(), e.getEquipment(),
                        e.getMeasureType(), !doneBefore.contains(e.getId()),
                        e.getEquipment() == current.getEquipment()))
                .toList();
    }

    // ── 후보정

    /** 종목 교체·세트 조정. 원래 값은 항목에 남는다 — 수행률의 분모다 */
    @Transactional
    public RoutineResponse updateItem(Long userId, Long routineId, Long itemId, UpdateItemRequest request) {
        if (request.lacksExpected()) {
            throw new ApiException(ErrorCode.VALIDATION_ERROR, "고칠 때 보던 종목과 세트 수를 함께 보내 주세요.");
        }
        Routine routine = lockToday(userId, routineId);
        RoutineItem item = mustFindItem(routine, itemId);
        requireAsExpected(item, request);

        if (request.exerciseId() != null) {
            Exercise exercise = exerciseRepository.findVisible(request.exerciseId(), userId)
                    .orElseThrow(() -> ApiException.notFound("종목"));
            if (exercise.isCustom()) {
                throw new ApiException(ErrorCode.VALIDATION_ERROR, "직접 만든 종목은 루틴에 넣을 수 없어요.");
            }
            boolean sameMuscle = MuscleGroup.of(exercise.getPrimaryMuscle(), exercise.getDeltRegion())
                    .map(g -> g == item.getMuscleGroup()).orElse(false);
            if (!sameMuscle) {
                // 다른 부위로 바꾸면 루틴의 근거(이 부위가 부족하다)가 성립하지 않는다
                throw new ApiException(ErrorCode.VALIDATION_ERROR, "같은 부위의 종목으로만 바꿀 수 있습니다.");
            }
            boolean elsewhere = itemRepository.findByRoutineIdOrderByPositionAsc(routine.getId()).stream()
                    .anyMatch(other -> !other.getId().equals(item.getId()) && !other.isRemoved()
                            && other.getExerciseId().equals(exercise.getId()));
            if (elsewhere) {
                // 같은 종목이 두 항목이면 그날 세트가 두 항목에 다 잡혀 진행이 두 번 세어진다
                throw new ApiException(ErrorCode.VALIDATION_ERROR, "이미 오늘 루틴에 있는 종목입니다.");
            }
            boolean firstTime = !historyRepository.exercisesDoneBefore(userId, routine.getRoutineDate())
                    .contains(exercise.getId());
            item.replaceExercise(exercise.getId(), RepRange.of(exercise.getMeasureType()), firstTime);
        }
        if (request.plannedSets() != null) {
            item.adjustSets(request.plannedSets());
        }
        return toResponse(routine);
    }

    /**
     * 종목 빼기. 지우지 않고 표시만 한다 — 원래 계획은 수행률의 분모로 남는다.
     *
     * @param expectedExerciseId 빼겠다고 확인한 종목. 그사이 다른 종목이 됐으면 빼지 않는다. 예전 화면은 보내지 않아 {@code null}이다
     */
    @Transactional
    public RoutineResponse removeItem(Long userId, Long routineId, Long itemId, Long expectedExerciseId) {
        Routine routine = lockToday(userId, routineId);
        RoutineItem item = mustFindItem(routine, itemId);
        if (!item.isRemoved() && expectedExerciseId != null && !expectedExerciseId.equals(item.getExerciseId())) {
            throw new ApiException(ErrorCode.ROUTINE_ITEM_CHANGED, "그사이 종목이 바뀌어 루틴에서 빼지 않았어요.");
        }
        item.remove();
        return toResponse(routine);
    }

    // ── 만족도

    /** 루틴당 한 번. 답했거나 건너뛰었으면 다시 받지 않는다 */
    @Transactional
    public RoutineResponse feedback(Long userId, Long routineId, FeedbackRequest request) {
        Routine routine = mustFind(userId, routineId);
        if (routine.feedbackClosed()) {
            throw new ApiException(ErrorCode.ROUTINE_FEEDBACK_EXISTS);
        }
        OffsetDateTime now = OffsetDateTime.now(clock);
        if (Boolean.TRUE.equals(request.skipped())) {
            routine.skipFeedback(now);
        } else if (request.rating() != null) {
            routine.recordFeedback(request.rating(), request.reason(), now);
        } else {
            throw new ApiException(ErrorCode.VALIDATION_ERROR, "만족도를 골라 주세요.");
        }
        return toResponse(routine);
    }

    // ── 도우미

    private RoutinePolicy policy() {
        return properties.policy(analysisProperties.volume().optimalThrough());
    }

    /**
     * 이 사용자의 루틴·기록에서 이름과 부위를 찾을 종목 — 기본 종목과 자기 종목(숨긴 것까지). 남의 내 종목은 읽지 않는다.
     * 자기 종목도 읽는 것은 "루틴 부위를 운동했는가"(만족도 질문)를 셀 때 내 종목으로 한 세트도 세어야 해서다.
     * 후보·교체 후보에서는 내 종목을 뺀다.
     */
    private Map<Long, Exercise> exercisesFor(Long userId) {
        return exerciseRepository.findAllForUser(userId).stream()
                .collect(Collectors.toMap(Exercise::getId, Function.identity()));
    }

    private Routine mustFind(Long userId, Long routineId) {
        return routineRepository.findByIdAndUserId(routineId, userId).orElseThrow(() -> ApiException.notFound("루틴"));
    }

    /** 후보정은 오늘 루틴만 — 지난 루틴을 고치면 이미 쌓인 수행률·후보정 기록이 바뀐다. 항목은 잠근 뒤에 읽는다 */
    private Routine lockToday(Long userId, Long routineId) {
        Routine routine = routineRepository.findForUpdate(routineId, userId)
                .orElseThrow(() -> ApiException.notFound("루틴"));
        if (!routine.getRoutineDate().isEqual(LocalDate.now(clock))) {
            throw new ApiException(ErrorCode.VALIDATION_ERROR, "지난 루틴은 바꿀 수 없습니다.");
        }
        return routine;
    }

    private RoutineItem mustFindItem(Routine routine, Long itemId) {
        return itemRepository.findByIdAndRoutineId(itemId, routine.getId())
                .orElseThrow(() -> ApiException.notFound("루틴 항목"));
    }

    /**
     * 화면이 알던 항목이 아니면 고치지 않는다 — 다른 창·기기에서 바꿨거나, 늦게 닿은 옛 요청이다(결정 기록 D-43). 행을 잠근 뒤에 부른다.
     * 이미 바꾸려던 값이면 다시 닿은 같은 요청으로 보고 받는다. 세트 수만 바꿀 때도 종목을 본다 — 보던 종목의 세트 수다.
     */
    private static void requireAsExpected(RoutineItem item, UpdateItemRequest request) {
        if (request.expectedExerciseIds() == null) {
            return;
        }
        boolean asExpected = !item.isRemoved()
                && isEither(item.getExerciseId(), request.expectedExerciseIds(), request.exerciseId())
                && (request.expectedPlannedSets() == null
                || isEither((int) item.getPlannedSets(), request.expectedPlannedSets(), request.plannedSets()));
        if (!asExpected) {
            throw new ApiException(ErrorCode.ROUTINE_ITEM_CHANGED);
        }
    }

    private static <T> boolean isEither(T now, List<T> expected, T wanted) {
        return expected.contains(now) || now.equals(wanted);
    }

    /** 그날 루틴 부위에 본세트를 하나라도 체크했나 — 만족도를 물을 조건 */
    private boolean trainedRoutineMuscle(Long userId, LocalDate date, List<RoutineItem> items,
                                         Map<Long, Exercise> exercises) {
        Set<MuscleGroup> muscles = items.stream()
                .filter(i -> !i.isRemoved())
                .map(RoutineItem::getMuscleGroup)
                .collect(Collectors.toSet());
        return historyRepository.setsOn(userId, date).stream()
                .map(r -> exercises.get(r.exerciseId()))
                .filter(e -> e != null)
                .map(e -> MuscleGroup.of(e.getPrimaryMuscle(), e.getDeltRegion()))
                .anyMatch(g -> g.isPresent() && muscles.contains(g.get()));
    }

    private RoutineResponse toResponse(Routine routine) {
        return toResponse(routine, itemRepository.findByRoutineIdOrderByPositionAsc(routine.getId()),
                exercisesFor(routine.getUserId()));
    }

    private RoutineResponse toResponse(Routine routine, List<RoutineItem> items, Map<Long, Exercise> exercises) {
        Map<Long, Integer> setsOnDay = historyRepository.setsOn(routine.getUserId(), routine.getRoutineDate()).stream()
                .collect(Collectors.toMap(ExerciseDaysRow::exerciseId, r -> (int) r.count()));

        List<RoutineItemResponse> itemResponses = items.stream().map(item -> {
            Exercise e = exercises.get(item.getExerciseId());
            return new RoutineItemResponse(item.getId(), item.getPosition(), item.getMuscleGroup(),
                    item.getMuscleGroup().label(), item.getExerciseId(), e.getNameKo(), e.getNameEn(),
                    e.getMeasureType(), e.getEquipment(), item.getPlannedSets(), item.getTargetMin(),
                    item.getTargetMax(), item.isFirstTime(), item.getBasisWeeklySets(), item.getBasisVerdict(),
                    item.getBasisVerdict().label(), item.isRemoved(), item.adjusted(),
                    setsOnDay.getOrDefault(item.getExerciseId(), 0));
        }).toList();

        List<RoutineItemResponse> active = itemResponses.stream().filter(i -> !i.removed()).toList();
        int totalSets = active.stream().mapToInt(RoutineItemResponse::plannedSets).sum();
        int doneSets = active.stream().mapToInt(i -> Math.min(i.doneSets(), i.plannedSets())).sum();
        boolean isToday = routine.getRoutineDate().isEqual(LocalDate.now(clock));
        boolean askFeedback = isToday && !routine.feedbackClosed()
                && trainedRoutineMuscle(routine.getUserId(), routine.getRoutineDate(), items, exercises);

        return new RoutineResponse(routine.getId(), routine.getRoutineDate(), routine.getReferenceDate(),
                routine.getGeneratedBy(), routine.getReason(), comment(routine, items), lowConfidence(routine), totalSets,
                doneSets,
                itemResponses,
                new FeedbackState(routine.getFeedbackRating(), routine.getFeedbackReason(), routine.isFeedbackSkipped()),
                askFeedback);
    }

    /**
     * 종목 설명. 교체·빼기를 했으면 지금 남은 항목으로 규칙 문장을 다시 고른다 — 만들 때의 설명은 바꾼 종목 이름이나
     * 뺀 코어("코어로 마무리")를 말할 수 있다. 세트만 바꿨으면 설명이 맞으므로(숫자가 없다) 그대로 둔다.
     * 저장된 설명은 바꾸지 않는다 — LLM 채택률 같은 지표가 만들 때의 값을 본다.
     */
    private static String comment(Routine routine, List<RoutineItem> items) {
        boolean reshaped = items.stream().anyMatch(item -> item.isRemoved() || item.swapped());
        if (!reshaped) {
            return routine.getComment();
        }
        return RuleComposer.comment(items.stream()
                .filter(item -> !item.isRemoved())
                .map(item -> new PlannedItem(item.getMuscleGroup(), item.getExerciseId(), item.getPlannedSets()))
                .toList());
    }

    /** 만든 날 기준 최근 4주에 본세트를 한 날이 신뢰도 임계에 못 미친다(분석 5.5와 같은 기준) */
    private boolean lowConfidence(Routine routine) {
        LocalDate to = routine.getReferenceDate();
        int days = sessionRepository.countWorkingSetDays(
                routine.getUserId(), to.minusDays(analysisProperties.periodDaysBack()), to);
        return days < analysisProperties.confidenceSessionThreshold();
    }
}
