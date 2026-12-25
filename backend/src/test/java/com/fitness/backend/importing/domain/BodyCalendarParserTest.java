package com.fitness.backend.importing.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.junit.jupiter.api.Assertions.assertTimeout;

import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import com.fitness.backend.importing.BodyCalendarSamples;
import com.fitness.backend.importing.domain.ParsedLog.ParsedDay;
import com.fitness.backend.importing.domain.ParsedLog.ParsedExercise;
import com.fitness.backend.importing.domain.ParsedLog.ParsedSet;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 바디캘린더 글 읽기(「기록가져오기_설계서」 3장) */
class BodyCalendarParserTest {

    private static final LocalDate D1 = LocalDate.of(2026, 11, 17);
    private static final LocalDate D2 = LocalDate.of(2026, 11, 18);

    @Test
    @DisplayName("샘플 두 개 — 날짜 순, N분, 종목 이름·수식어, 세트 수. 유산소는 빠지고 (슈퍼세트)는 떼어진다")
    void samples() {
        // 뒤 날짜를 먼저 붙여넣어도 날짜 순이다
        ParsedLog log = BodyCalendarParser.parse(BodyCalendarSamples.second(D2) + "\n" + BodyCalendarSamples.first(D1));

        assertThat(log.days()).extracting(ParsedDay::date).containsExactly(D1, D2);
        assertThat(log.days()).extracting(ParsedDay::minutes).containsExactly(110, 3);
        assertThat(log.unknownLines()).isEmpty();

        ParsedDay first = log.days().get(0);
        assertThat(first.exercises()).extracting(ParsedExercise::source).containsExactly(
                "월 슬라이드", "풀업: 맨몸", "랫풀다운: 오버핸드", "랫풀다운: 언더핸드", "벤치 프레스: 바벨",
                "숄더 프레스: 스탠딩, 원암, 덤벨", "덤벨 컬: 번갈아가며, 인클라인", "트라이셉스 익스텐션: 스탠딩, 덤벨",
                "푸시다운", "페이스 풀: 케이블", "사이드 레터럴 레이즈: 핀 머신");
        assertThat(first.exercises()).extracting(exercise -> exercise.sets().size())
                .containsExactly(3, 10, 3, 3, 9, 6, 8, 3, 3, 3, 3);
        ParsedExercise shoulder = first.exercises().get(5);
        assertThat(shoulder.name()).isEqualTo("숄더 프레스");
        assertThat(shoulder.modifiers()).containsExactly("스탠딩", "원암", "덤벨");

        ParsedDay second = log.days().get(1);
        assertThat(second.exercises()).extracting(ParsedExercise::source)
                .containsExactly("플랭크: 기본", "풀업: 중량", "벤치 프레스: 바벨");
        assertThat(second.exercises()).extracting(exercise -> exercise.sets().size()).containsExactly(3, 5, 4);
    }

    @Test
    @DisplayName("세트 값 — kg·회, 회만, 시간(초). 맨몸 kg도 읽어 둔다(버리는 것은 저장 때). 웜업·드랍은 종류로")
    void setValues() {
        ParsedLog log = BodyCalendarParser.parse(BodyCalendarSamples.first(D1) + "\n" + BodyCalendarSamples.second(D2));
        List<ParsedExercise> first = log.days().get(0).exercises();
        List<ParsedExercise> second = log.days().get(1).exercises();

        assertThat(first.get(0).sets().get(0)).isEqualTo(new ParsedSet(SetKind.SET, null, 30, null));
        assertThat(first.get(1).sets().get(0)).isEqualTo(new ParsedSet(SetKind.SET, new BigDecimal("81"), 19, null));
        assertThat(second.get(0).sets()).containsOnly(new ParsedSet(SetKind.SET, null, null, 120));
        assertThat(second.get(2).sets()).extracting(ParsedSet::kind)
                .containsExactly(SetKind.WARMUP, SetKind.DROP, SetKind.SET, SetKind.SET);
        assertThat(second.get(2).sets().get(0).weightKg()).isEqualByComparingTo("20");
    }

    @Test
    @DisplayName("실패 세트 — '실패 35kg 5/10회'는 해낸 5회·목표 10회. 보통 세트에 붙은 목표(8/10회)는 해낸 횟수만, 0회 실패는 버림")
    void failureSets() {
        String text = BodyCalendarSamples.one(D1, "숄더 프레스: 앉아서, 핀 머신",
                "1세트 35kg 7회", "2세트 35kg 8/10회", "실패 35kg 5/10회", "실패 35kg 0/10회", "실패 12/15회");
        ParsedLog log = BodyCalendarParser.parse(text);
        List<ParsedSet> sets = log.days().get(0).exercises().get(0).sets();

        assertThat(sets).containsExactly(
                new ParsedSet(SetKind.SET, new BigDecimal("35"), 7, null),
                new ParsedSet(SetKind.SET, new BigDecimal("35"), 8, null),
                new ParsedSet(SetKind.FAIL, new BigDecimal("35"), 5, null, 10),
                new ParsedSet(SetKind.FAIL, null, 12, null, 15));
        assertThat(log.unknownLines()).containsExactly("실패 35kg 0/10회");
    }

    @Test
    @DisplayName("날짜 줄이 없으면 IMPORT_FORMAT_UNKNOWN")
    void unknownFormat() {
        assertThatThrownBy(() -> BodyCalendarParser.parse("오늘 벤치 3세트 했음\n1세트 40kg 10회"))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.errorCode()).isEqualTo(ErrorCode.IMPORT_FORMAT_UNKNOWN));
        assertThatThrownBy(() -> BodyCalendarParser.parse("")).isInstanceOf(ApiException.class);
    }

    @Test
    @DisplayName("CRLF·줄바꿈 없는 공백·빈 줄 빠짐도 읽는다 — 세트 줄 다음의 이름 줄이 새 종목")
    void looseWhitespace() {
        String text = "2026-11-18 바디캘린더 1번째 운동 일지\r\n"
                + "자유 운동 40분 6세트 1.2톤\r\n"
                + "풀업: 중량\r\n"
                + "1세트  40kg 10회\r\n"
                + "덤벨 컬\r\n"
                + "1세트 10kg 12회\r\n";
        ParsedDay day = BodyCalendarParser.parse(text).days().get(0);

        assertThat(day.minutes()).isEqualTo(40);
        assertThat(day.exercises()).extracting(ParsedExercise::source).containsExactly("풀업: 중량", "덤벨 컬");
        assertThat(day.exercises().get(0).sets()).hasSize(1);
    }

    @Test
    @DisplayName("모르는 줄은 건너뛰고 남긴다. 유산소만 있는 날은 빠진다")
    void unknownLines() {
        String text = BodyCalendarSamples.one(D1, "벤치 프레스: 바벨", "1세트 40kg 10회", "2세트 90lb 10회")
                + "\n덤벨 컬\n1세트 10kg 12회\n"
                + "\n" + BodyCalendarSamples.one(D2, "런닝: 트레드밀", "1구간 9.0km/h 04:30 1");
        ParsedLog log = BodyCalendarParser.parse(text);

        assertThat(log.days()).hasSize(1);
        assertThat(log.days().get(0).exercises()).extracting(ParsedExercise::source)
                .containsExactly("벤치 프레스: 바벨", "덤벨 컬");
        assertThat(log.days().get(0).exercises().get(0).sets()).hasSize(1);
        assertThat(log.unknownLines()).containsExactly("2세트 90lb 10회");
    }

    @Test
    @DisplayName("같은 날짜라도 일지 번호가 다르면 따로 — 글에 나온 순서대로, N분도 일지마다. 번호가 없는 일지도 따로")
    void sameDateDifferentNumbers() {
        String body = "\n\n자유 운동 %d분\n\n덤벨 컬\n1세트 10kg 12회\n\n";
        String text = D1 + " 바디캘린더 1,472번째 운동 일지" + body.formatted(40)
                + D1 + " 바디캘린더 1471번째 운동 일지" + body.formatted(20)
                + D1 + " 바디캘린더 운동 일지" + body.formatted(10);

        assertThat(BodyCalendarParser.parse(text).days())
                .extracting(ParsedDay::date, ParsedDay::sourceWorkoutId, ParsedDay::minutes)
                .containsExactly(tuple(D1, "1472", 40), tuple(D1, "1471", 20), tuple(D1, null, 10));
    }

    @Test
    @DisplayName("줄 끝에 붙은 날짜 줄에서 나눈다 — 세트가 무게·횟수든 시간이든, 번호가 있든 없든")
    void gluedHeaders() {
        String first = BodyCalendarSamples.second(D1).strip();
        String text = first + D2 + " 바디캘린더 운동 일지\n\n플랭크: 기본\n1세트 02:00"
                + D2 + " 바디캘린더 1,473번째 운동 일지\n\n덤벨 컬\n1세트 10kg 12회";
        ParsedLog log = BodyCalendarParser.parse(text);

        assertThat(log.unknownLines()).isEmpty();
        assertThat(log.days()).extracting(ParsedDay::date, ParsedDay::sourceWorkoutId)
                .containsExactly(tuple(D1, "472"), tuple(D2, null), tuple(D2, "1473"));
        assertThat(log.days().get(0).exercises()).isEqualTo(BodyCalendarParser.parse(first).days().get(0).exercises());
        assertThat(log.days().get(1).exercises().get(0).sets()).containsExactly(new ParsedSet(SetKind.SET, null, null, 120));
    }

    @Test
    @DisplayName("날짜만 적힌 줄이나 줄 가운데의 '바디캘린더'에서는 나누지 않는다")
    void datesInNotes() {
        String text = BodyCalendarSamples.one(D1, "벤치 프레스: 바벨", "1세트 40kg 10회", "메모 " + D2 + " 다시",
                D2.toString(), "메모 " + D2 + " 바디캘린더에서 봄", "2세트 40kg 10회");
        assertThat(BodyCalendarParser.parse(text).days()).extracting(ParsedDay::date).containsExactly(D1);
    }

    @Test
    @DisplayName("샘플을 통째로 되풀이해도 한 번 읽은 것과 같고, 뺀 수를 센다. 공백·줄바꿈 꼴이 달라도 같다")
    void repeatedSamples() {
        String once = BodyCalendarSamples.first(D1) + "\n" + BodyCalendarSamples.second(D2);
        List<ParsedDay> expected = BodyCalendarParser.parse(once).days();
        String odd = once.replace("\n", "\u2028").replace(" ", "\u202f ").replace("바디캘린더", "\u200b바디캘린더");

        List<ParsedDay> days = BodyCalendarParser.parse(once.strip() + once + odd).days();
        assertThat(days).extracting(ParsedDay::exercises)
                .containsExactly(expected.get(0).exercises(), expected.get(1).exercises());
        assertThat(days).extracting(ParsedDay::minutes).containsExactly(110, 3);
        assertThat(days).extracting(ParsedDay::dropped).containsExactly(2, 2);
        assertThat(expected).extracting(ParsedDay::dropped).containsExactly(0, 0);
    }

    @Test
    @DisplayName("번호가 같은데 세트 하나·세트 번호·N분·유산소라도 다르면 알린다. 근력 세트가 없는 되풀이(잘린 글)는 없는 것과 같다")
    void sameNumberOtherContent() {
        String once = BodyCalendarSamples.second(D2);
        for (String other : List.of(once.replace("2세트 40kg 10회", "2세트 40kg 9회"), once.replace("5세트 40kg 10회\n", ""),
                once.replace("5세트 40kg", "6세트 40kg"), once.replace("3분", "4분"), once.replace("9.0km/h", "8.0km/h"))) {
            assertThat(other).isNotEqualTo(once);
            assertThatThrownBy(() -> BodyCalendarParser.parse(once + other))
                    .isInstanceOfSatisfying(ApiException.class,
                            e -> assertThat(e.errorCode()).isEqualTo(ErrorCode.VALIDATION_ERROR))
                    .hasMessageContaining("11월 18일 472번째 일지가 두 번 있는데 내용이 달라요");
        }

        String cut = once.substring(0, once.indexOf("플랭크"));
        for (String text : List.of(cut + once, once + cut, cut.lines().findFirst().orElseThrow() + "\n" + once)) {
            assertThat(BodyCalendarParser.parse(text).days()).singleElement()
                    .satisfies(day -> assertThat(day.exercises()).hasSize(3))
                    .satisfies(day -> assertThat(day.minutes()).isEqualTo(3));
        }
    }

    @Test
    @DisplayName("번호가 없으면 똑같아도 빼지 않고 표시한다")
    void unnumberedRepeats() {
        String a = BodyCalendarSamples.one(D1, "덤벨 컬", "1세트 10kg 12회").replace(" 1번째", "");
        String b = BodyCalendarSamples.one(D1, "덤벨 컬", "1세트 12kg 8회").replace(" 1번째", "");
        assertThat(BodyCalendarParser.parse(a + a + b + a.replace(D1.toString(), D2.toString())).days())
                .extracting(ParsedDay::date, ParsedDay::repeat, ParsedDay::dropped)
                .containsExactly(tuple(D1, null, 0), tuple(D1, ParsedLog.Repeat.SAME, 0),
                        tuple(D1, ParsedLog.Repeat.OTHER, 0), tuple(D2, null, 0));
    }

    @Test
    @DisplayName("일지 제목을 인용한 메모에서는 나누지 않는다 — 뒤에 말이 이어지거나, 앞이 세트의 끝이 아니거나, 줄 처음이거나")
    void quotedTitles() {
        for (String memo : List.of("메모: %s 바디캘린더 2번째 운동 일지 참고", "메모: %s 바디캘린더 2번째 운동 일지",
                "메모:%s 바디캘린더 2번째 운동 일지", "어제(%s 바디캘린더 운동 일지)보다 힘듦", "%s 바디캘린더 2번째 운동 일지 참고",
                "%s 바디캘린더에서 봄", "3세트 40kg 10회 메모 %s 바디캘린더 2번째 운동 일지",
                "3세트 40kg 10회 %s 바디캘린더 2번째 운동 일지보다 가벼움", "%s 다시", "메모:%s 바디캘린더 2번째 운동 일지 참고",
                "3세트 40kg 10회%s 바디캘린더 2번째 운동 일지 참고", "3세트 40kg 10회 %s 바디캘린더", "%s 바디캘린더 2번째 운동",
                "어제 %1$s 바디캘린더 1번째 운동 일지, %1$s 바디캘린더 2번째 운동 일지")) {
            String text = BodyCalendarSamples.one(D2, "벤치 프레스: 바벨", "1세트 40kg 10회", "2세트 40kg 10회",
                    memo.formatted(D1)) + "\n덤벨 컬\n1세트 10kg 12회\n";
            assertThat(BodyCalendarParser.parse(text).days()).as(memo).singleElement().satisfies(day -> {
                assertThat(day.date()).isEqualTo(D2);
                assertThat(day.exercises()).extracting(ParsedExercise::source).containsExactly("벤치 프레스: 바벨", "덤벨 컬");
                assertThat(day.exercises().get(0).sets()).hasSize(2);
            });
        }
        // 요약 줄 앞의 메모
        String text = D2 + " 바디캘린더 3번째 운동 일지\n메모: " + D1 + " 바디캘린더 2번째 운동 일지\n자유 운동 40분\n\n덤벨 컬\n1세트 10kg 12회";
        assertThat(BodyCalendarParser.parse(text).days()).extracting(ParsedDay::date).containsExactly(D2);
    }

    @Test
    @DisplayName("줄바꿈 없이 붙은 일지는 앞 일지가 무엇으로 끝나든 나눈다")
    void gluedAfterAnyEnding() {
        String next = D2 + " 바디캘린더 473번째 운동 일지\n\n이두1\n\n자유 운동 20분 1세트 120kg\n\n덤벨 컬\n1세트 10kg 12회\n";
        for (String end : List.of("2세트 40kg 10회", "2세트 40kg 8/10회", "실패 35kg 0/10회", "드랍 40kg 10회", "2세트 30회",
                "2세트 02:00", "2세트 1:02:00", "2세트 90lb 10회", "런닝: 트레드밀\n1구간 9.0km/h 04:30 1", "푸시다운", "푸시다운\n힘들었음")) {
            for (String gap : List.of("", " ")) {
                if (gap.isEmpty() || end.endsWith("회") || end.endsWith("0") || end.endsWith("1")) {
                    List<ParsedDay> days = BodyCalendarParser.parse(
                            BodyCalendarSamples.one(D1, "벤치 프레스: 바벨", "1세트 40kg 10회", end).strip() + gap + next).days();
                    assertThat(days).as(end + gap).extracting(ParsedDay::date, ParsedDay::sourceWorkoutId, ParsedDay::minutes)
                            .containsExactly(tuple(D1, "1", null), tuple(D2, "473", 20));
                    assertThat(days.get(1).exercises()).extracting(ParsedExercise::source).containsExactly("덤벨 컬");
                }
            }
        }
    }

    @Test
    @DisplayName("줄바꿈이 있든 없든, 제목 뒤에 다른 말이 있든 없든 같은 두 일지로 읽는다 — 날짜·번호·시간·세트")
    void gluedOrNotWithTailOrNot() {
        for (String end : List.of("2세트 60kg 10회", "2세트 40kg 8/10회", "2세트 02:00", "2세트 30회")) {
            for (String gap : List.of("\n\n", "\n", "", " ")) {
                for (String tail : List.of("", " (공유)", "(공유)", " 참고", " (" + D1 + " 바디캘린더 1번째 운동 일지)")) {
                    for (String summary : List.of("\n\n이두1\n\n자유 운동 20분\n\n", "\n자유 운동 20분 1세트 120kg\n")) {
                        String text = D1 + " 바디캘린더 1번째 운동 일지\n\n가슴1\n\n자유 운동 40분\n\n벤치 프레스: 바벨\n1세트 60kg 10회\n" + end
                                + gap + D2 + " 바디캘린더 2번째 운동 일지" + tail + summary + "덤벨 컬\n1세트 10kg 12회\n";
                        ParsedLog log = BodyCalendarParser.parse(text);
                        assertThat(log.unknownLines()).as(text).isEmpty();
                        assertThat(log.days()).as(text)
                                .extracting(ParsedDay::date, ParsedDay::sourceWorkoutId, ParsedDay::minutes)
                                .containsExactly(tuple(D1, "1", 40), tuple(D2, "2", 20));
                        assertThat(log.days()).as(text).extracting(day -> day.exercises().stream()
                                        .map(exercise -> exercise.source() + " " + exercise.sets().size()).toList())
                                .containsExactly(List.of("벤치 프레스: 바벨 2"), List.of("덤벨 컬 1"));
                    }
                }
            }
        }
    }

    @Test
    @DisplayName("제목이 수천 번 나오거나 빈 줄이 수만 줄인 글(100KB 안팎)도 금방 읽는다")
    void longTextIsFast() {
        String title = D1 + " 바디캘린더 운동 일지";
        for (String text : List.of("1세트 " + ("1회 x " + title + " ").repeat(2200) + "\n자유 운동 3분",
                "1세트 1회" + title.repeat(2700) + "\n자유 운동 3분", (title + " a\n").repeat(1300) + "\n".repeat(50_000) + "끝")) {
            assertTimeout(Duration.ofSeconds(2),
                    () -> BodyCalendarParser.parse(BodyCalendarSamples.one(D2, "벤치 프레스", "1세트 40kg 10회", text)));
        }
    }

    @Test
    @DisplayName("날짜 줄 뒤에 다른 말이 붙은 글도 바로 아래 요약 줄이 있으면 일지로 읽는다")
    void titleWithTail() {
        String text = D1 + " 바디캘린더 3번째 운동 일지 (공유)\n\n이두1\n\n자유 운동 20분\n\n덤벨 컬\n1세트 10kg 12회";
        assertThat(BodyCalendarParser.parse(text).days()).extracting(ParsedDay::date, ParsedDay::sourceWorkoutId)
                .containsExactly(tuple(D1, "3"));
    }
}
