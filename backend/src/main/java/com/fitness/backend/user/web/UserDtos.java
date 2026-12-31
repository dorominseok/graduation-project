package com.fitness.backend.user.web;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fitness.backend.common.validation.MaxUtf8Bytes;
import com.fitness.backend.user.domain.User;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** 프로필 API의 요청·응답. */
public final class UserDtos {

    private UserDtos() {
    }

    private static final String RIR_QUICK_INPUT =
            "휴식 중 RIR 빠른 입력. 쉬는 동안 휴식 타이머 위에서 방금 한 세트의 RIR을 적는다. 처음에는 true.";
    private static final String RIR_LAST_REFERENCE =
            "직전 RIR 참고. RIR을 고르는 자리에 지난번 같은 순서 세트의 RIR을 함께 보인다. 처음에는 false.";
    private static final String UNCHANGED = " 보내지 않거나 null이면 그대로 둔다. 적어 둔 RIR은 바뀌지 않는다.";

    /**
     * 프로필 응답. 계정 정보와 로그인 방법, 마지막으로 적은 몸무게(없으면 null, 결정 기록 D-26), 기록 화면의 RIR 설정 둘(D-48).
     * 본인에게만 준다 — 그룹 응답에는 없다
     */
    public record MeResponse(Long userId, String email, String nickname,
                             LoginMethods loginMethods, OffsetDateTime createdAt, BigDecimal bodyWeightKg,
                             @Schema(description = RIR_QUICK_INPUT, requiredMode = REQUIRED) boolean rirQuickInput,
                             @Schema(description = RIR_LAST_REFERENCE, requiredMode = REQUIRED) boolean rirLastReference) {

        public static MeResponse from(User user) {
            return new MeResponse(user.getId(), user.getEmail(), user.getNickname(),
                    new LoginMethods(user.hasPassword(), user.getGoogleId() != null),
                    user.getCreatedAt(), user.getBodyWeightKg(), user.isRirQuickInput(), user.isRirLastReference());
        }
    }

    /**
     * 이 계정의 로그인 방법. 화면이 비밀번호 변경을 보일지, 탈퇴 확인을 비밀번호와
     * 구글 중 무엇으로 받을지 정한다.
     */
    public record LoginMethods(boolean password, boolean google) {
    }

    /**
     * 부분 수정. 닉네임·몸무게·RIR 설정을 바꾼다. 보내지 않으면 그대로 둔다. 닉네임은 가입처럼 공백만은 안 되고, 몸무게는
     * 20~300kg(기록 화면 맨몸 종목 카드의 체중 칸이 보낸다, 결정 기록 D-26). RIR 설정은 하나씩 따로 바꿀 수 있다(D-48).
     */
    public record UpdateMeRequest(
            @Pattern(regexp = "(?s).*\\S.*", message = "공백만으로는 지을 수 없습니다.")
            @Size(min = 1, max = 50, message = "1자 이상 50자 이하여야 합니다.") String nickname,
            @DecimalMin(value = "20", message = "20 이상이어야 합니다.")
            @DecimalMax(value = "300", message = "300 이하여야 합니다.")
            @Digits(integer = 3, fraction = 2, message = "소수점 두 자리까지 입력할 수 있습니다.") BigDecimal bodyWeightKg,
            @Schema(description = RIR_QUICK_INPUT + UNCHANGED, types = {"boolean", "null"}) Boolean rirQuickInput,
            @Schema(description = RIR_LAST_REFERENCE + UNCHANGED, types = {"boolean", "null"}) Boolean rirLastReference) {
    }

    /**
     * 회원 탈퇴 요청.
     *
     * <p>본인 확인을 다시 받는 것은 액세스 토큰만으로 실행되는 되돌릴 수 없는
     * 동작이기 때문이다. 비밀번호가 있는 계정은 비밀번호로, 구글로만 가입한 계정은
     * 구글 로그인을 한 번 더 해서 받은 ID 토큰({@code googleCredential})으로 확인한다.
     */
    public record DeleteMeRequest(String password, String googleCredential) {
    }

    /**
     * 비밀번호 변경 요청.
     *
     * <p>현재 비밀번호를 다시 받는 것은 탈퇴와 같은 이유다 — 액세스 토큰만 있으면
     * 실행되는 동작인데, 자리를 비운 사이 남이 바꾸면 계정을 통째로 빼앗긴다.
     *
     * <p>{@code newPassword}의 규칙은 가입과 같다 — 8자 이상, BCrypt가 받는 72바이트까지.
     */
    public record ChangePasswordRequest(
            @NotBlank(message = "필수 항목입니다.")
            String currentPassword,

            @NotBlank(message = "필수 항목입니다.")
            @Size(min = 8, max = 72, message = "8자 이상 72자 이하여야 합니다.")
            @MaxUtf8Bytes(value = 72, message = "너무 깁니다. 영문·숫자는 72자, 한글은 24자까지 쓸 수 있습니다.")
            String newPassword) {
    }
}
