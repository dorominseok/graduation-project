package com.fitness.backend.importing.domain;

import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import com.fitness.backend.importing.domain.ParsedLog.ParsedDay;
import com.fitness.backend.importing.domain.ParsedLog.ParsedExercise;
import com.fitness.backend.importing.domain.ParsedLog.ParsedSet;
import com.fitness.backend.importing.domain.ParsedLog.Repeat;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * 바디캘린더의 "운동 일지 내보내기" 글을 읽는다(「기록가져오기_설계서」 3장).
 *
 * <p>줄 단위로 읽는다. 날짜 줄이 새 일지를 열고(같은 날짜라도 {@code N번째}가 다르면 따로), 세트 줄이 아닌 줄이 종목 이름이며, 그 아래 세트 줄이 그 종목의
 * 세트다. 빈 줄은 종목의 끝이다 — 빈 줄이 빠져도 세트 줄 다음의 이름 줄이 새 종목을 연다.
 *
 * <p>한 글에 같은 일지가 되풀이되면(결정 기록 D-31) 번호까지 똑같은 것은 한 번만 읽고, 번호가 같은데 내용이 다르면 읽지 않고
 * 알린다. 번호가 없으면 같은 일지인지 알 수 없어 모두 읽고 표시만 한다. 세트끼리는 견주지 않는다.
 *
 * <pre>
 * 2026-11-18 바디캘린더 472번째 운동 일지   ← 날짜
 * 유산소1 복부1 등1 가슴1                    ← 부위 요약(버림)
 * 자유 운동 3분 10세트 2.8톤                 ← 전체 요약(N분만 씀)
 * 벤치 프레스: 바벨                          ← 종목 이름
 * 웜업 20kg 10회                             ← 세트
 * 1세트 40kg 10회
 * </pre>
 */
public final class BodyCalendarParser {

    /** {@code 2026-11-18 바디캘린더 472번째 운동 일지}. 번호는 없을 수 있다. 줄 처음에서도, 앞 줄 끝에 붙은 것도 이것으로 찾는다 */
    private static final Pattern TITLE =
            Pattern.compile("(\\d{4}-\\d{2}-\\d{2}) 바디캘린더(?: (\\d[\\d,]{0,18}) ?번째)?( 운동 일지)?");
    /** 일지가 끝날 수 있는 줄 — 세트({@code 3세트 40kg 10회}, {@code 1세트 02:00})와 유산소 구간. 길이를 묶어 긴 글에서 느려지지 않게 */
    private static final Pattern ENDING =
            Pattern.compile("^(?:(?:\\d+세트|웜업|드랍|실패) .{0,60}(?:\\d ?회|\\d:\\d{2})|\\d+구간 .{0,60}\\d)$");
    /** 뒤에 오는 말을 인용하는 글자 — {@code 메모: }, {@code 어제(} */
    private static final String QUOTING = " :([<\"'“‘「";
    /** 날짜 줄 다음, "낱말+숫자"만 있는 줄 — {@code 가슴2 등3 어깨3} */
    private static final Pattern PARTS = Pattern.compile("^[^\\d ]+\\d+(?: [^\\d ]+\\d+)*$");
    /** {@code 자유 운동 110분 18.4톤}, {@code 자유 운동 3분 10세트 2.8톤}. 앞의 이름은 루틴마다 다를 수 있다 */
    private static final Pattern SUMMARY =
            Pattern.compile("^(?:.+ )?(\\d+)분(?: \\d+세트)?(?: [\\d.,]+(?:톤|kg))?$");
    /** 세트 줄의 머리 — {@code 1세트}, {@code 웜업}, {@code 드랍}, {@code 실패}. 뒤는 값 */
    private static final Pattern SET = Pattern.compile("^(?:\\d+세트|(웜업|드랍|실패)) (.+)$");
    /** 횟수는 {@code 10회}, 또는 목표가 붙은 {@code 5/10회}(10회 중 5회 — 실패 세트에 나온다). 앞의 해낸 횟수를 쓴다 */
    private static final Pattern WEIGHT_REPS = Pattern.compile("^(\\d+(?:\\.\\d+)?) ?kg (\\d+)(?:/(\\d+))? ?회$");
    private static final Pattern REPS = Pattern.compile("^(\\d+)(?:/(\\d+))? ?회$");
    private static final Pattern TIME = Pattern.compile("^(?:(\\d+):)?(\\d{1,2}):(\\d{2})$");
    /** 유산소 구간 — {@code 1구간 9.0km/h 04:30 1}. 이 줄이 있는 종목은 통째로 뺀다(결정 3) */
    private static final Pattern CARDIO = Pattern.compile("^\\d+구간 ");
    /** 이름 앞의 묶음 표시 — {@code (슈퍼세트) 푸시다운} */
    private static final Pattern TAG = Pattern.compile("^\\([^)]*\\) *");

    /** 원래 이름의 최대 길이 — 맞춘 이름 기억(V17)의 칸 크기 */
    public static final int MAX_SOURCE_LENGTH = 200;

    private BodyCalendarParser() {
    }

    /**
     * @throws ApiException 날짜 줄이 하나도 없으면 {@code IMPORT_FORMAT_UNKNOWN}, 번호가 같은 일지의 내용이 서로 다르면
     *                      {@code VALIDATION_ERROR}
     */
    public static ParsedLog parse(String text) {
        List<DayBuilder> days = new ArrayList<>();
        List<String> unknown = new ArrayList<>();
        DayBuilder day = null;
        ExerciseBuilder current = null;

        List<String> lines = linesOf(text);
        for (int i = 0; i < lines.size(); i++) {
            int glued = gluedTitle(lines, i, day);
            if (glued > 0) {
                String both = lines.get(i);
                lines.set(i, both.substring(0, glued).strip());
                lines.add(i + 1, both.substring(glued));
            }
            String line = lines.get(i);
            if (line.isEmpty()) {
                current = null;
                continue;
            }

            Header header = headerOf(lines, i);
            if (header != null) {
                if (day == null || !day.header.equals(header) || !day.exercises.isEmpty()) {
                    day = new DayBuilder(header);
                    days.add(day);
                }
                day.inHeader = true;
                current = null;
                continue;
            }
            if (day == null) {
                unknown.add(line);
                continue;
            }
            day.lines.add(line);

            Matcher set = SET.matcher(line);
            if (set.matches()) {
                ParsedSet parsed = current == null ? null : setOf(set.group(1), set.group(2));
                if (parsed == null) {
                    unknown.add(line);
                } else {
                    current.sets.add(parsed);
                    day.inHeader = false;
                }
                continue;
            }
            if (CARDIO.matcher(line).find()) {
                if (current == null) {
                    unknown.add(line);
                } else {
                    current.cardio = true;
                    day.inHeader = false;
                }
                continue;
            }

            if (day.inHeader && headerLine(line, day)) {
                continue;
            }
            current = new ExerciseBuilder(line);
            day.exercises.add(current);
        }

        if (days.isEmpty()) {
            throw new ApiException(ErrorCode.IMPORT_FORMAT_UNKNOWN);
        }

        days.forEach(builder -> builder.read(unknown));
        List<ParsedDay> result = settleRepeats(days.stream().filter(builder -> !builder.parsed.isEmpty()).toList())
                .stream()
                .sorted(Comparator.comparing(builder -> builder.header.date()))
                .map(DayBuilder::build)
                .toList();
        return new ParsedLog(result, List.copyOf(unknown));
    }

    /** 날짜와 번호가 같은 일지가 또 나왔을 때 — 하나로 볼지, 알릴지, 물을지 */
    private static List<DayBuilder> settleRepeats(List<DayBuilder> days) {
        Map<Header, List<DayBuilder>> seen = new HashMap<>();
        List<DayBuilder> kept = new ArrayList<>();
        for (DayBuilder day : days) {
            List<DayBuilder> before = seen.computeIfAbsent(day.header, header -> new ArrayList<>());
            boolean same = before.stream().anyMatch(day::sameContent);
            if (!before.isEmpty() && day.header.workoutId() != null) {
                if (!same) {
                    throw new ApiException(ErrorCode.VALIDATION_ERROR,
                            "%d월 %d일 %s번째 일지가 두 번 있는데 내용이 달라요. 하나씩 따로 붙여넣어 주세요.".formatted(
                                    day.header.date().getMonthValue(), day.header.date().getDayOfMonth(),
                                    day.header.workoutId()));
                }
                before.get(0).dropped++;
                continue;
            }
            if (!before.isEmpty()) {
                day.repeat = same ? Repeat.SAME : Repeat.OTHER;
            }
            before.add(day);
            kept.add(day);
        }
        return kept;
    }

    /** 줄로 나누고 공백을 정리한다. 줄바꿈은 어느 꼴이든(CRLF·U+2028 등) 받는다 */
    private static List<String> linesOf(String text) {
        return Pattern.compile("\\R").splitAsStream(text == null ? "" : text)
                .map(BodyCalendarParser::normalize)
                .collect(Collectors.toCollection(ArrayList::new));
    }

    /**
     * 앞 줄 끝에 붙은 날짜 줄이 시작하는 자리. 없으면 -1.
     *
     * <p>메모에 날짜 줄을 인용한 것과 가려야 한다. 날짜 줄 뒤에 다른 말이 있으면 줄 처음에서와 같이({@link #headerOf}) 바로 아래에
     * 요약 줄이 와야 한다. 앞부분은 일지의 끝(세트, 유산소 구간, 날짜 줄)이어야 한다. 다른 줄(세트 없는 종목 이름, 메모)로 끝난
     * 일지는 띄어쓰기 없이 붙었고 바로 아래에 요약 줄이 올 때만 나눈다.
     */
    private static int gluedTitle(List<String> lines, int index, DayBuilder day) {
        String line = lines.get(index);
        Matcher title = TITLE.matcher(line);
        if (line.isEmpty() || !title.find(1)) {
            return -1;
        }
        boolean summary = summaryFollows(lines, index);
        boolean anyEnding = summary && (day == null || !day.exercises.isEmpty()) && headerOf(lines, index) == null;
        int joined = -1;
        do {
            boolean whole = title.group(3) != null && title.end() == line.length();
            String before = line.substring(0, title.start());
            if ((whole || summary) && endsJournal(before.strip())) {
                return title.start();
            }
            if (anyEnding && QUOTING.indexOf(before.charAt(before.length() - 1)) < 0) {
                joined = title.start();
            }
        } while (title.find());
        return joined;
    }

    private static boolean endsJournal(String line) {
        return ENDING.matcher(line).matches() || TITLE.matcher(line).matches();
    }

    /** 빈 줄을 빼고 바로 다음 줄이 부위 요약이나 전체 요약인지 — 바디캘린더 글은 날짜 줄 다음에 이것이 온다 */
    private static boolean summaryFollows(List<String> lines, int index) {
        return lines.stream().skip(index + 1L).filter(line -> !line.isEmpty()).findFirst()
                .filter(line -> PARTS.matcher(line).matches() || SUMMARY.matcher(line).matches())
                .isPresent();
    }

    /** 줄 앞뒤 공백을 떼고, 줄 안의 공백(탭, 줄바꿈 없는 공백 같은 유니코드 공백 포함)을 한 칸으로. 폭 없는 공백은 지운다 */
    private static String normalize(String raw) {
        return raw.replaceAll("[\\u200B\\u2060\\uFEFF]", "").replaceAll("[\\s\\h]+", " ").strip();
    }

    /** 날짜 줄. 일지 번호까지 같아야 같은 일지다 */
    private record Header(LocalDate date, String workoutId) {
    }

    /** 그 줄이 날짜 줄이면. 뒤에 다른 말이 붙었으면(메모일 수 있다) 바로 아래에 요약 줄이 올 때만 날짜 줄로 본다 */
    private static Header headerOf(List<String> lines, int index) {
        String line = lines.get(index);
        Matcher matcher = TITLE.matcher(line);
        if (!matcher.lookingAt() || matcher.end() < line.length() && !summaryFollows(lines, index)) {
            return null;
        }
        try {
            String number = matcher.group(2);
            return new Header(LocalDate.parse(matcher.group(1)), number == null ? null : number.replace(",", ""));
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** 날짜 줄 다음의 요약 줄이면 읽고 true */
    private static boolean headerLine(String line, DayBuilder day) {
        Matcher summary = SUMMARY.matcher(line);
        if (summary.matches()) {
            if (day.minutes == null) {
                day.minutes = parseIntOrNull(summary.group(1));
            }
            return true;
        }
        return PARTS.matcher(line).matches();
    }

    /** 세트 값. 모르는 꼴이거나 저장할 수 없는 값(0회 — 하나도 못 한 실패 세트 포함, 0초, 너무 큰 수)이면 null */
    private static ParsedSet setOf(String kindWord, String values) {
        SetKind kind = kindWord == null ? SetKind.SET
                : switch (kindWord) {
                    case "웜업" -> SetKind.WARMUP;
                    case "드랍" -> SetKind.DROP;
                    default -> SetKind.FAIL;
                };

        Matcher weightReps = WEIGHT_REPS.matcher(values);
        if (weightReps.matches()) {
            BigDecimal weight = new BigDecimal(weightReps.group(1));
            Integer reps = repsOf(weightReps.group(2));
            boolean weightFits = weight.scale() <= 2 && weight.precision() - weight.scale() <= 4;
            return reps == null || !weightFits ? null
                    : new ParsedSet(kind, weight, reps, null, targetOf(kind, reps, weightReps.group(3)));
        }
        Matcher reps = REPS.matcher(values);
        if (reps.matches()) {
            Integer count = repsOf(reps.group(1));
            return count == null ? null : new ParsedSet(kind, null, count, null, targetOf(kind, count, reps.group(2)));
        }
        Matcher time = TIME.matcher(values);
        if (time.matches()) {
            Integer hours = time.group(1) == null ? 0 : parseIntOrNull(time.group(1));
            Integer minutes = parseIntOrNull(time.group(2));
            Integer seconds = parseIntOrNull(time.group(3));
            if (hours == null || minutes == null || seconds == null || seconds >= 60 || hours > 24) {
                return null;
            }
            int total = hours * 3600 + minutes * 60 + seconds;
            return total == 0 ? null : new ParsedSet(kind, null, null, total);
        }
        return null;
    }

    /**
     * 실패 세트의 목표 횟수(`5/10회`의 10). 실패 세트만 — 바디캘린더는 보통 세트에도 `8/10회`처럼 목표를 붙이지만 그건 실패로
     * 표시하지 않은 세트다. 목표가 해낸 횟수보다 크지 않으면(`10/10회`) 실패가 아니어서 버린다.
     */
    private static Integer targetOf(SetKind kind, int reps, String digits) {
        if (kind != SetKind.FAIL || digits == null) {
            return null;
        }
        Integer target = repsOf(digits);
        return target == null || target <= reps ? null : target;
    }

    private static Integer repsOf(String digits) {
        Integer value = parseIntOrNull(digits);
        return value == null || value < 1 || value > Short.MAX_VALUE ? null : value;
    }

    private static Integer parseIntOrNull(String digits) {
        try {
            return Integer.valueOf(digits);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static final class DayBuilder {
        private final Header header;
        private final List<ExerciseBuilder> exercises = new ArrayList<>();
        /** 날짜 줄 아래의 빈 줄 아닌 줄들. 정리한 뒤의 글이라 공백·줄바꿈만 다른 것은 같다 */
        private final List<String> lines = new ArrayList<>();
        /** 저장할 수 있는 종목 */
        private final List<ParsedExercise> parsed = new ArrayList<>();
        private Integer minutes;
        /** 날짜 줄 바로 다음, 첫 세트 전 — 요약 줄이 올 자리 */
        private boolean inHeader;
        /** 똑같아서 뺀 되풀이의 수 */
        private int dropped;
        private Repeat repeat;

        private DayBuilder(Header header) {
            this.header = header;
        }

        /** 유산소와 세트 없는 이름은 뺀다. 세트 없는 이름은 모르는 줄로 남긴다 */
        private void read(List<String> unknown) {
            for (ExerciseBuilder exercise : exercises) {
                if (exercise.cardio) {
                    continue;
                }
                ParsedExercise built = exercise.build();
                if (built == null) {
                    unknown.add(exercise.title);
                } else {
                    parsed.add(built);
                }
            }
        }

        /** 글이 줄 하나까지 같고 읽은 결과도 같은지. 세트 줄의 순서(`4세트`)와 `N분`도 글에 들어 있다 */
        private boolean sameContent(DayBuilder other) {
            return lines.equals(other.lines) && parsed.equals(other.parsed);
        }

        private ParsedDay build() {
            return new ParsedDay(header.date(), header.workoutId(), minutes, List.copyOf(parsed), dropped, repeat);
        }
    }

    private static final class ExerciseBuilder {
        private final String title;
        private final List<ParsedSet> sets = new ArrayList<>();
        private boolean cardio;

        private ExerciseBuilder(String title) {
            this.title = title;
        }

        /** {@code (슈퍼세트)}를 떼고 {@code :} 앞을 이름, 뒤를 쉼표로 나눠 수식어로 */
        private ParsedExercise build() {
            if (sets.isEmpty()) {
                return null;
            }
            String stripped = title;
            Matcher tag = TAG.matcher(stripped);
            while (tag.find()) {
                stripped = stripped.substring(tag.end());
                tag = TAG.matcher(stripped);
            }

            int colon = indexOfColon(stripped);
            String name = (colon < 0 ? stripped : stripped.substring(0, colon)).strip();
            List<String> modifiers = colon < 0 ? List.of() : Arrays.stream(stripped.substring(colon + 1).split(","))
                    .map(String::strip)
                    .filter(word -> !word.isEmpty())
                    .toList();
            if (name.isEmpty()) {
                return null;
            }
            String source = modifiers.isEmpty() ? name : name + ": " + String.join(", ", modifiers);
            if (source.length() > MAX_SOURCE_LENGTH) {
                return null;
            }
            return new ParsedExercise(source, name, modifiers, List.copyOf(sets));
        }

        private static int indexOfColon(String text) {
            int ascii = text.indexOf(':');
            int wide = text.indexOf('：');
            if (ascii < 0) {
                return wide;
            }
            return wide < 0 ? ascii : Math.min(ascii, wide);
        }
    }
}
