package com.fitness.backend.user.web;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import com.fitness.backend.auth.jwt.JwtProvider;
import com.fitness.backend.common.web.ApiV1Controller;
import com.fitness.backend.user.service.UserService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;

/** 프로필 API. */
@ApiV1Controller
@RequestMapping("/users/me")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @Operation(summary = "내 정보 조회")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "프로필")
    })
    @GetMapping
    public UserDtos.MeResponse me(@AuthenticationPrincipal JwtProvider.AuthenticatedUser principal) {
        return UserDtos.MeResponse.from(userService.get(principal.userId()));
    }

    @Operation(summary = "내 정보 수정")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "수정된 프로필"),
            @ApiResponse(responseCode = "400", description = "값이 올바르지 않음")
    })
    @PatchMapping
    public UserDtos.MeResponse update(@AuthenticationPrincipal JwtProvider.AuthenticatedUser principal,
                                      @Valid @RequestBody UserDtos.UpdateMeRequest request) {
        return UserDtos.MeResponse.from(userService.update(principal.userId(), request));
    }

    /**
     * 비밀번호 변경.
     *
     * <p>성공하면 이 사용자의 리프레시 토큰이 전부 폐기된다. 쿠키는 여기서 지우지 않는다 — 쿠키는 {@code /auth}
     * 아래로만 실려 와서(「API_명세서」 2.3) 이 요청은 그것이 누구의 것인지 모른다. 같은 브라우저의 다른 탭에서 로그인한 사람의 것일 수
     * 있다. 폐기된 쿠키는 뒤이어 부르는 로그아웃이나 다음 재발급의 실패가 지운다.
     */
    @Operation(summary = "비밀번호 변경")
    @ApiResponses({
            @ApiResponse(responseCode = "204", description = "변경 완료"),
            @ApiResponse(responseCode = "401", description = "현재 비밀번호가 맞지 않음")
    })
    @PatchMapping("/password")
    public ResponseEntity<Void> changePassword(
            @AuthenticationPrincipal JwtProvider.AuthenticatedUser principal,
            @Valid @RequestBody UserDtos.ChangePasswordRequest request) {
        userService.changePassword(principal.userId(), request.currentPassword(), request.newPassword());
        return ResponseEntity.noContent().build();
    }

    /** 회원 탈퇴. 계정과 기록을 되돌릴 수 없게 지운다. 쿠키를 지우지 않는 까닭은 비밀번호 변경과 같다. */
    @Operation(summary = "회원 탈퇴")
    @ApiResponses({
            @ApiResponse(responseCode = "204", description = "계정과 기록이 모두 삭제됨 — 되돌릴 수 없다")
    })
    @DeleteMapping
    public ResponseEntity<Void> delete(@AuthenticationPrincipal JwtProvider.AuthenticatedUser principal,
                                       @Valid @RequestBody UserDtos.DeleteMeRequest request) {
        userService.delete(principal.userId(), request.password(), request.googleCredential());
        return ResponseEntity.noContent().build();
    }
}
