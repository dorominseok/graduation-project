package com.fitness.backend.workout.web;

import com.fitness.backend.workout.domain.Rir;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.annotation.JsonDeserialize;
import tools.jackson.databind.deser.std.StdDeserializer;

/**
 * 요청의 {@code manualRir}. "보내지 않음"과 "{@code null}로 보냄"을 가른다.
 *
 * <p>요청에 없으면 이 객체가 {@code null}이고(그대로 두기), {@code null}로 왔으면 {@code value}가 {@code null}이다(지우기).
 * 다른 칸처럼 0을 "지움"으로 쓸 수는 없다 — RIR 0은 실제로 적는 값이다.
 *
 * <p>0~4의 정수만 받는다. 스프링의 기본 변환은 {@code 2.7}을 2로, {@code "2"}를 2로, {@code true}를 1로 바꿔 저장한다.
 */
@JsonDeserialize(using = RirInput.Reader.class)
public record RirInput(Short value) {

    static final class Reader extends StdDeserializer<RirInput> {

        Reader() {
            super(RirInput.class);
        }

        @Override
        public RirInput deserialize(JsonParser parser, DeserializationContext context) {
            if (parser.currentToken() == JsonToken.VALUE_NUMBER_INT) {
                int value = parser.getIntValue();
                if (value >= 0 && value <= Rir.MAX) {
                    return new RirInput((short) value);
                }
            }
            return context.reportInputMismatch(this, "RIR은 0부터 %d까지의 정수나 null이어야 합니다.", Rir.MAX);
        }

        @Override
        public RirInput getNullValue(DeserializationContext context) {
            return new RirInput(null);
        }

        @Override
        public RirInput getAbsentValue(DeserializationContext context) {
            return null;
        }
    }
}
