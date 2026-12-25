package com.fitness.backend.common.error;

import java.util.List;

/**
 * 애플리케이션이 의도적으로 발생시키는 오류. {@link ErrorCode}를 갖고 있어
 * 예외 핸들러가 상태 코드와 응답 본문을 만들 수 있다.
 *
 * <p>메시지를 따로 주지 않으면 {@link ErrorCode#defaultMessage()}를 쓴다. 상황별
 * 안내가 필요할 때만 덮어쓴다 — 예컨대 {@code GROUP_LIMIT_EXCEEDED}는 그룹 인원과
 * 내 그룹 수 중 무엇이 찼는지 알려야 한다.
 */
public class ApiException extends RuntimeException {

    private final transient ErrorCode errorCode;
    private final transient List<ErrorResponse.FieldError> errors;

    public ApiException(ErrorCode errorCode) {
        this(errorCode, errorCode.defaultMessage());
    }

    public ApiException(ErrorCode errorCode, String message) {
        this(errorCode, message, List.of());
    }

    /** @param errors 요청의 어느 자리가 왜 막혔는지 — 여러 개를 한 번에 보내는 요청에서 쓴다 */
    public ApiException(ErrorCode errorCode, String message, List<ErrorResponse.FieldError> errors) {
        super(message);
        this.errorCode = errorCode;
        this.errors = List.copyOf(errors);
    }

    public ApiException(ErrorCode errorCode, String message, Throwable cause) {
        super(message, cause);
        this.errorCode = errorCode;
        this.errors = List.of();
    }

    public ErrorCode errorCode() {
        return errorCode;
    }

    public List<ErrorResponse.FieldError> errors() {
        return errors;
    }

    /** 자주 쓰는 404를 짧게 만든다. */
    public static ApiException notFound(String what) {
        return new ApiException(ErrorCode.RESOURCE_NOT_FOUND, what + "을(를) 찾을 수 없습니다.");
    }
}
