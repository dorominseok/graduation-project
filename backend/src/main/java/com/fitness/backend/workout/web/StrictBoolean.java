package com.fitness.backend.workout.web;

import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.deser.std.StdDeserializer;

/** {@code true}·{@code false}만 받는다. 기본 변환은 {@code 1}과 {@code "true"}도 참으로 받는다. {@code null}은 보내지 않은 것과 같다 */
final class StrictBoolean extends StdDeserializer<Boolean> {

    StrictBoolean() {
        super(Boolean.class);
    }

    @Override
    public Boolean deserialize(JsonParser parser, DeserializationContext context) {
        if (parser.currentToken() == JsonToken.VALUE_TRUE) {
            return Boolean.TRUE;
        }
        if (parser.currentToken() == JsonToken.VALUE_FALSE) {
            return Boolean.FALSE;
        }
        return (Boolean) context.reportInputMismatch(this, "true나 false여야 합니다.");
    }
}
