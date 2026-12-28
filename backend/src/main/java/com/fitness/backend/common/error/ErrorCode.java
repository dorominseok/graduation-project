package com.fitness.backend.common.error;

import org.springframework.http.HttpStatus;

/**
 * 애플리케이션 오류 코드.
 *
 * <p>클라이언트의 분기는 HTTP 상태가 아니라 이 {@code code} 값으로 한다. 같은 상태에
 * 여러 사유가 있기 때문이다 — 예컨대 {@code 401}만으로는 "헤더가 없다"와 "토큰이
 * 만료됐다"를 구분할 수 없는데, 전자는 로그인 화면으로 보내야 하고 후자는
 * {@code /auth/refresh}를 시도해야 한다.
 *
 * <p>기본 메시지는 사용자에게 그대로 노출될 수 있으므로 한국어로 두고, 서버 내부
 * 사정을 드러내지 않는다.
 */
public enum ErrorCode {

    VALIDATION_ERROR(HttpStatus.BAD_REQUEST, "입력값을 확인해주세요."),
    INVALID_MEASURE_INPUT(HttpStatus.BAD_REQUEST, "이 종목에 맞지 않는 입력입니다."),
    INVALID_DATE_RANGE(HttpStatus.BAD_REQUEST, "날짜 범위가 올바르지 않습니다."),
    IMPORT_FORMAT_UNKNOWN(HttpStatus.BAD_REQUEST, "바디캘린더 운동 일지 형식이 아니에요."),

    AUTHENTICATION_REQUIRED(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."),
    INVALID_CREDENTIALS(HttpStatus.UNAUTHORIZED, "이메일 또는 비밀번호가 올바르지 않습니다."),
    TOKEN_EXPIRED(HttpStatus.UNAUTHORIZED, "로그인이 만료되었습니다."),
    TOKEN_INVALID(HttpStatus.UNAUTHORIZED, "다시 로그인해주세요."),
    GOOGLE_LOGIN_FAILED(HttpStatus.UNAUTHORIZED, "구글 로그인을 확인하지 못했습니다. 다시 시도해주세요."),

    ACCESS_DENIED(HttpStatus.FORBIDDEN, "접근 권한이 없습니다."),
    RESOURCE_NOT_FOUND(HttpStatus.NOT_FOUND, "대상을 찾을 수 없습니다."),
    METHOD_NOT_ALLOWED(HttpStatus.METHOD_NOT_ALLOWED, "이 주소에서 쓸 수 없는 요청 방식입니다."),

    EMAIL_ALREADY_EXISTS(HttpStatus.CONFLICT, "이미 사용 중인 이메일입니다."),
    DAY_ALREADY_RECORDED(HttpStatus.CONFLICT, "그 날짜에는 이미 기록이 있습니다."),
    IMPORT_CONFLICT(HttpStatus.CONFLICT, "전에 가져온 기록과 겹치는 일지가 있어요."),
    GROUP_LIMIT_EXCEEDED(HttpStatus.CONFLICT, "그룹 한도를 넘었습니다."),
    ROUTINE_FEEDBACK_EXISTS(HttpStatus.CONFLICT, "이미 답한 루틴입니다."),
    ROUTINE_ITEM_CHANGED(HttpStatus.CONFLICT, "그사이 루틴이 바뀌어 저장하지 않았어요."),
    EXERCISE_NAME_TAKEN(HttpStatus.CONFLICT, "이미 있는 종목 이름이에요."),
    EXERCISE_LIMIT_EXCEEDED(HttpStatus.CONFLICT, "직접 만든 종목은 100개까지예요."),

    UNSUPPORTED_MEDIA_TYPE(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "요청 본문은 JSON이어야 합니다."),
    RATE_LIMITED(HttpStatus.TOO_MANY_REQUESTS, "요청이 너무 많습니다. 잠시 후 다시 시도해주세요."),
    INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR, "일시적인 오류가 발생했습니다.");

    private final HttpStatus status;
    private final String defaultMessage;

    ErrorCode(HttpStatus status, String defaultMessage) {
        this.status = status;
        this.defaultMessage = defaultMessage;
    }

    public HttpStatus status() {
        return status;
    }

    public String defaultMessage() {
        return defaultMessage;
    }
}
