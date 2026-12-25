package com.fitness.backend.importing.service;

import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import com.fitness.backend.common.error.ErrorResponse;
import com.fitness.backend.exercise.repository.ExerciseRepository;
import com.fitness.backend.importing.domain.BodyCalendarParser;
import com.fitness.backend.importing.domain.CuratedNames;
import com.fitness.backend.importing.domain.ExerciseMatcher;
import com.fitness.backend.importing.domain.ImportAlias;
import com.fitness.backend.importing.domain.MatchStatus;
import com.fitness.backend.importing.domain.ParsedLog;
import com.fitness.backend.importing.domain.ParsedLog.ParsedDay;
import com.fitness.backend.importing.domain.ParsedLog.ParsedExercise;
import com.fitness.backend.importing.domain.SetKind;
import com.fitness.backend.importing.domain.SourceName;
import com.fitness.backend.importing.repository.ImportAliasRepository;
import com.fitness.backend.importing.web.ImportDtos.ExerciseBrief;
import com.fitness.backend.importing.web.ImportDtos.ImportDay;
import com.fitness.backend.importing.web.ImportDtos.ImportExercise;
import com.fitness.backend.importing.web.ImportDtos.ImportRequest;
import com.fitness.backend.importing.web.ImportDtos.ImportResponse;
import com.fitness.backend.importing.web.ImportDtos.ImportSet;
import com.fitness.backend.importing.web.ImportDtos.ImportedDay;
import com.fitness.backend.importing.web.ImportDtos.PreviewDay;
import com.fitness.backend.importing.web.ImportDtos.PreviewExercise;
import com.fitness.backend.importing.web.ImportDtos.PreviewResponse;
import com.fitness.backend.workout.service.WorkoutService;
import com.fitness.backend.workout.web.WorkoutDtos.ImportChoice;
import com.fitness.backend.workout.web.WorkoutDtos.ImportConflict;
import com.fitness.backend.workout.web.WorkoutDtos.ImportDayResult;
import com.fitness.backend.workout.web.WorkoutDtos.ImportedJournal;
import com.fitness.backend.workout.web.WorkoutDtos.ImportedSet;
import com.fitness.backend.workout.web.WorkoutDtos.ImportedSetIds;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 다른 앱 기록 가져오기(「기록가져오기_설계서」). 첫 판은 바디캘린더 글만 읽는다.
 *
 * <p>미리보기는 읽고 맞추기만 하고 저장하지 않는다. 저장은 화면이 미리보기에서 정한 종목으로 보내고, 서버는 세트
 * 저장과 같은 규칙으로 다시 확인한다. 하루라도 막히면 아무것도 넣지 않는다(한 트랜잭션).
 */
@Service
@Transactional(readOnly = true)
public class ImportService {

    private static final Logger log = LoggerFactory.getLogger(ImportService.class);

    static final int MAX_DAYS = 31;

    /** 세트 고정 번호(UUID v5)의 이름 공간. 바꾸면 전에 가져온 글을 다시 넣을 때 두 번 들어간다 */
    private static final UUID NAMESPACE = UUID.fromString("ad7cd7d8-0c81-4978-a060-086cc5f7bee4");
    private static final String SOURCE_APP = "bodycalendar";

    private final ExerciseRepository exerciseRepository;
    private final ImportAliasRepository aliasRepository;
    private final CuratedNames curatedNames;
    private final WorkoutService workoutService;
    private final Clock clock;

    public ImportService(ExerciseRepository exerciseRepository, ImportAliasRepository aliasRepository,
                         CuratedNames curatedNames, WorkoutService workoutService, Clock clock) {
        this.exerciseRepository = exerciseRepository;
        this.aliasRepository = aliasRepository;
        this.curatedNames = curatedNames;
        this.workoutService = workoutService;
        this.clock = clock;
    }

    /** 글을 날짜별로 읽고 우리 종목에 맞춘다. 미래 날짜는 뺀다(결정 12) */
    public PreviewResponse preview(Long userId, String text) {
        ParsedLog parsed = BodyCalendarParser.parse(text);
        logUnknownLines(parsed.unknownLines());

        LocalDate today = LocalDate.now(clock);
        List<ParsedDay> days = parsed.days().stream().filter(day -> !day.date().isAfter(today)).toList();
        mustFit(days.stream().map(ParsedDay::date).toList());

        ExerciseMatcher matcher = matcherFor(userId);
        return new PreviewResponse(days.stream()
                .map(day -> new PreviewDay(day.date(), day.sourceWorkoutId(), day.minutes(),
                        day.exercises().stream().map(exercise -> toPreview(exercise, matcher)).toList(),
                        day.repeat() == null ? null : switch (day.repeat()) {
                            case SAME -> "번호 없는 똑같은 일지가 또 있어요";
                            case OTHER -> "번호 없는 일지가 같은 날 또 있어요";
                        }))
                .toList(), days.stream().mapToInt(ParsedDay::dropped).sum());
    }

    /**
     * 미리보기에서 정한 대로 넣는다. {@code remember}인 짝은 기억한다.
     *
     * <p>전에 가져온 기록과 겹치는데 같은 일지인지 알 수 없는 것이 있으면 {@code IMPORT_CONFLICT}로 모두 되돌리고, 어느
     * 일지인지 {@code errors}에 담는다. 화면이 {@code onConflict}를 정해 같은 요청을 다시 보낸다(결정 기록 D-28).
     */
    @Transactional
    public ImportResponse save(Long userId, ImportRequest request) {
        List<ImportDay> days = request.days();
        mustFit(days.stream().map(ImportDay::date).toList());
        // 하루의 일지는 한꺼번에 넘긴다. 날짜 순으로 도는 것은 두 요청이 여러 날을 서로 반대 순서로 잠그지 않게
        Map<LocalDate, List<Integer>> byDate = new TreeMap<>();
        for (int i = 0; i < days.size(); i++) {
            byDate.computeIfAbsent(days.get(i).date(), date -> new ArrayList<>()).add(i);
        }
        byDate.values().forEach(sameDate -> mustBeDistinct(sameDate.stream().map(days::get).toList()));

        ImportedDay[] results = new ImportedDay[days.size()];
        Map<Integer, ImportConflict> conflicts = new TreeMap<>();
        byDate.forEach((date, indexes) -> {
            List<ImportDayResult> imported = workoutService.importDay(userId, date,
                    journalsOf(userId, indexes.stream().map(days::get).toList()));
            for (int k = 0; k < imported.size(); k++) {
                int index = indexes.get(k);
                ImportDayResult result = imported.get(k);
                results[index] = new ImportedDay(date, numberOf(days.get(index)), result.sessionId(), result.added(),
                        result.alreadyThere(), result.skipped());
                if (result.conflict() != null) {
                    conflicts.put(index, result.conflict());
                }
            }
        });
        if (!conflicts.isEmpty()) {
            throw conflictOf(days, conflicts);
        }

        // 세트가 모두 들어간 뒤에 — 위에서 종목이 보이는지, 기록 방식이 맞는지 이미 확인했다
        for (ImportDay day : days) {
            if (day.onConflict() == ImportChoice.SKIP) {
                continue;
            }
            for (ImportExercise exercise : day.exercises()) {
                if (exercise.rememberOrDefault()) {
                    aliasRepository.upsert(userId, SourceName.normalize(exercise.source()), exercise.exerciseId());
                }
            }
        }
        return new ImportResponse(List.of(results));
    }

    private static void mustFit(List<LocalDate> dates) {
        if (dates.stream().distinct().count() > MAX_DAYS) {
            throw new ApiException(ErrorCode.VALIDATION_ERROR, "한 번에 31일까지 가져올 수 있어요.");
        }
    }

    /** 같은 날짜는 일지 번호가 달라야 두 번 받는다. 번호가 없으면 둘째부터 사용자가 고른 답이 있어야 한다(D-31) */
    private static void mustBeDistinct(List<ImportDay> sameDate) {
        Set<String> numbers = new HashSet<>();
        for (ImportDay day : sameDate) {
            String number = numberOf(day);
            if (!numbers.add(number) && (number != null || day.onConflict() == null)) {
                throw new ApiException(ErrorCode.VALIDATION_ERROR, "같은 날짜가 두 번 있어요.");
            }
        }
    }

    /** 일지 번호. 비었으면 null */
    private static String numberOf(ImportDay day) {
        String number = day.sourceWorkoutId() == null ? "" : day.sourceWorkoutId().strip();
        return number.isEmpty() ? null : number;
    }

    private static ApiException conflictOf(List<ImportDay> days, Map<Integer, ImportConflict> conflicts) {
        LocalDate first = days.get(conflicts.keySet().iterator().next()).date();
        String message = "%d월 %d일%s 일지가 전에 가져온 기록과 겹쳐요.".formatted(first.getMonthValue(),
                first.getDayOfMonth(), conflicts.size() == 1 ? "" : " 외 " + (conflicts.size() - 1) + "개");
        return new ApiException(ErrorCode.IMPORT_CONFLICT, message, conflicts.entrySet().stream()
                .map(entry -> new ErrorResponse.FieldError("days[" + entry.getKey() + "]", switch (entry.getValue()) {
                    case DIFFERENT -> "전에 가져온 기록과 내용이 달라요";
                    case PARTIAL -> "전에 가져온 기록과 일부만 같아요";
                    case IDENTICAL -> "이날 똑같은 기록이 이미 있어요";
                }))
                .toList());
    }

    private ExerciseMatcher matcherFor(Long userId) {
        Map<String, Long> aliases = aliasRepository.findByUserId(userId).stream()
                .collect(Collectors.toMap(alias -> SourceName.key(alias.getSourceName()), ImportAlias::getExerciseId,
                        (first, second) -> first));
        return new ExerciseMatcher(exerciseRepository.findAllVisible(userId), aliases, curatedNames.byKey());
    }

    private static PreviewExercise toPreview(ParsedExercise parsed, ExerciseMatcher matcher) {
        ExerciseMatcher.Result match = matcher.match(parsed);
        return new PreviewExercise(parsed.source(), match.status(),
                match.exercise() == null ? null : ExerciseBrief.of(match.exercise()),
                match.status() == MatchStatus.UNREGISTERED ? ExerciseMatcher.guess(parsed) : null,
                List.copyOf(ExerciseMatcher.savable(parsed.sets())),
                parsed.sets().stream()
                        .map(set -> new ImportSet(set.kind(), set.weightKg(), set.reps(), set.durationSec(),
                                set.targetReps()))
                        .toList());
    }

    /**
     * 하루의 일지들을 세트로 펼치고, 세트마다 고정 번호를 붙인다(결정 7) — 사용자·날짜·원래 이름·그 이름이 그 일지에서
     * 몇 번째로 나왔는지·몇 번째 세트·일지 번호로 정해져, 같은 글을 다시 넣으면 같은 번호가 나와 넣지 않는다.
     * 다른 종목을 빼고 넣어도 번호가 바뀌지 않게 "몇 번째 종목" 대신 "같은 이름의 몇 번째"를 쓴다.
     *
     * <p>일지 번호는 2026-12에 더했다. 그 전에 가져온 세트를 알아보려고 번호 없는 옛 값도 후보로 함께 준다 — 그때는 한 글에
     * 같은 날짜가 두 번 나오면 한 날로 합쳐 "몇 번째"를 이어 셌으므로, 이어 센 것과 일지마다 따로 센 것 둘이다. 번호 없는
     * 일지는 D-31까지 그렇게 합쳤으므로 이어 센 것도 후보다.
     *
     * <p>번호 없는 똑같은 일지를 여럿 추가하면 "새 회차로 추가" 번호에 몇 번째인지도 넣는다 — 같은 글을 다시 보내면 저마다 제
     * 회차를 찾는다. 건너뛰는 것은 세지 않고, 추가하는 일지의 회차를 자기 것으로 찾지 않게 따로 표시한다.
     */
    private static List<ImportedJournal> journalsOf(Long userId, List<ImportDay> sameDate) {
        Map<String, Integer> seenOnDate = new HashMap<>();
        Map<String, Integer> sameContent = new HashMap<>();
        boolean repeated = sameDate.stream().filter(day -> numberOf(day) == null).count() > 1;
        List<ImportedJournal> journals = new ArrayList<>();
        for (ImportDay day : sameDate) {
            String number = numberOf(day);
            String content = uuidV5(contentOf(day)).toString();
            if (repeated && number == null) {
                if (day.onConflict() == ImportChoice.SKIP) {
                    content += "\nskip";
                } else {
                    int before = sameContent.merge(content, 1, Integer::sum) - 1;
                    content += before == 0 ? "" : "\n" + before;
                }
            }
            Map<String, Integer> seen = new HashMap<>();
            List<ImportedSet> sets = new ArrayList<>();
            for (ImportExercise exercise : day.exercises()) {
                String key = SourceName.key(SourceName.normalize(exercise.source()));
                int nth = seen.merge(key, 1, Integer::sum) - 1;
                int nthOnDate = seenOnDate.merge(key, 1, Integer::sum) - 1;
                for (int i = 0; i < exercise.sets().size(); i++) {
                    ImportSet set = exercise.sets().get(i);
                    String old = setKey(userId, day.date(), key, nth, i);
                    String own = number == null ? old : old + "\nlog:" + number;
                    UUID merged = uuidV5(setKey(userId, day.date(), key, nthOnDate, i));
                    List<UUID> legacy = number == null ? List.of(merged) : List.of(merged, uuidV5(old));
                    sets.add(new ImportedSet(new ImportedSetIds(uuidV5(own), uuidV5(own + "\nadd:" + content), legacy),
                            exercise.exerciseId(), set.weightKg(), set.reps(), set.durationSec(), set.kind().warmup(),
                            set.kind() == SetKind.FAIL ? set.targetReps() : null));
                }
            }
            journals.add(new ImportedJournal(number != null, day.minutes(), sets, day.onConflict()));
        }
        return journals;
    }

    /** 바꾸면 전에 가져온 세트를 알아보지 못한다 */
    private static String setKey(Long userId, LocalDate date, String nameKey, int nth, int setIndex) {
        return String.join("\n", SOURCE_APP, String.valueOf(userId), date.toString(), nameKey, String.valueOf(nth),
                String.valueOf(setIndex));
    }

    /** 일지에 적힌 종목과 세트를 한 줄로. 글이 한 군데라도 바뀌면 달라진다 */
    private static String contentOf(ImportDay day) {
        return day.exercises().stream()
                .map(exercise -> SourceName.key(SourceName.normalize(exercise.source())) + exercise.sets().stream()
                        .map(set -> "\n" + set.kind() + "|" + (set.weightKg() == null ? null
                                : set.weightKg().stripTrailingZeros().toPlainString()) + "|" + set.reps() + "|"
                                + set.durationSec() + "|" + set.targetReps())
                        .collect(Collectors.joining()))
                .collect(Collectors.joining("\n"));
    }

    /** RFC 4122 이름 기반 UUID(SHA-1, 버전 5). 자바 표준에는 버전 3(MD5)만 있다 */
    static UUID uuidV5(String name) {
        try {
            MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
            sha1.update(ByteBuffer.allocate(16)
                    .putLong(NAMESPACE.getMostSignificantBits())
                    .putLong(NAMESPACE.getLeastSignificantBits())
                    .array());
            byte[] hash = sha1.digest(name.getBytes(StandardCharsets.UTF_8));
            hash[6] = (byte) ((hash[6] & 0x0f) | 0x50);
            hash[8] = (byte) ((hash[8] & 0x3f) | 0x80);
            ByteBuffer buffer = ByteBuffer.wrap(hash, 0, 16);
            return new UUID(buffer.getLong(), buffer.getLong());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-1이 없다", e);
        }
    }

    /** 바디캘린더 형식이 바뀌면 알아채게. 글 전체는 남기지 않는다 */
    private static void logUnknownLines(List<String> lines) {
        if (lines.isEmpty()) {
            return;
        }
        List<String> examples = lines.stream().limit(3)
                .map(line -> line.length() > 60 ? line.substring(0, 60) + "…" : line)
                .toList();
        log.info("기록 가져오기: 읽지 못한 줄 {}개 — 예: {}", lines.size(), examples);
    }
}
