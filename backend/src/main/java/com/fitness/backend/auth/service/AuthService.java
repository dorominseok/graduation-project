package com.fitness.backend.auth.service;

import com.fitness.backend.auth.domain.RefreshToken;
import com.fitness.backend.auth.google.GoogleIdentity;
import com.fitness.backend.auth.google.GoogleTokenVerifier;
import com.fitness.backend.auth.jwt.JwtProperties;
import com.fitness.backend.auth.jwt.JwtProvider;
import com.fitness.backend.auth.jwt.OpaqueTokenFactory;
import com.fitness.backend.auth.repository.RefreshTokenRepository;
import com.fitness.backend.common.error.ApiException;
import com.fitness.backend.common.error.ErrorCode;
import com.fitness.backend.user.domain.User;
import com.fitness.backend.user.repository.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 가입·로그인·재발급·로그아웃.
 */
@Service
@Transactional
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtProvider jwtProvider;
    private final OpaqueTokenFactory opaqueTokenFactory;
    private final JwtProperties jwtProperties;
    private final GoogleTokenVerifier googleTokenVerifier;
    private final Clock clock;

    public AuthService(UserRepository userRepository,
                       RefreshTokenRepository refreshTokenRepository,
                       PasswordEncoder passwordEncoder,
                       JwtProvider jwtProvider,
                       OpaqueTokenFactory opaqueTokenFactory,
                       JwtProperties jwtProperties,
                       GoogleTokenVerifier googleTokenVerifier,
                       Clock clock) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtProvider = jwtProvider;
        this.opaqueTokenFactory = opaqueTokenFactory;
        this.jwtProperties = jwtProperties;
        this.googleTokenVerifier = googleTokenVerifier;
        this.clock = clock;
    }

    /** 회원가입. 가입 직후 로그인 상태가 되도록 토큰을 함께 발급한다. */
    public AuthResult signUp(String email, String rawPassword, String nickname) {
        if (userRepository.existsByEmail(email)) {
            throw new ApiException(ErrorCode.EMAIL_ALREADY_EXISTS);
        }
        User user = userRepository.save(
                User.signUp(email, passwordEncoder.encode(rawPassword), nickname));
        return new AuthResult(user, startLogin(user));
    }

    /**
     * 로그인.
     *
     * <p>이메일이 없을 때와 비밀번호가 틀렸을 때 <b>같은 오류</b>를 준다.
     * 구분해서 알려주면 "이 이메일이 가입돼 있는가"를 외부에서 확인할 수 있게 된다.
     */
    public AuthResult login(String email, String rawPassword) {
        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new ApiException(ErrorCode.INVALID_CREDENTIALS));
        // 구글로만 가입한 계정도 같은 오류다. 다르게 알려주면 가입 방법이 드러난다
        if (!user.hasPassword() || !passwordEncoder.matches(rawPassword, user.getPasswordHash())) {
            throw new ApiException(ErrorCode.INVALID_CREDENTIALS);
        }
        // 확인하는 사이(해시 계산 약 0.1초) 비밀번호가 바뀌었으면, 바꾸며 모두 끝낸 로그인에 이것만 빠져 옛 비밀번호로 남는다
        userRepository.findForUpdateIfPasswordIs(user.getId(), user.getPasswordHash())
                .orElseThrow(() -> new ApiException(ErrorCode.INVALID_CREDENTIALS));
        return new AuthResult(user, startLogin(user));
    }

    /**
     * 구글 로그인. 처음이면 그 자리에서 가입하고, 이후로는 로그인한다 — 버튼 하나다.
     *
     * <p>찾는 순서: ① 구글 회원번호로 묶인 계정 → ② 같은 이메일로 가입한 계정에 묶기 →
     * ③ 새로 가입. ②는 구글이 그 이메일의 소유를 확인한 경우({@code email_verified})에만
     * 한다. 확인되지 않은 이메일로 묶으면 남의 이메일을 적은 구글 계정이 그 사람의 기록을
     * 가져갈 수 있다.
     *
     * <p>②에서 묶을 때 그 계정의 비밀번호를 지우고 리프레시 토큰을 모두 폐기한다. 가입은 이메일 주인인지
     * 확인하지 않으므로, 남이 이 이메일로 먼저 가입해 두었다면 그 비밀번호와 로그인이 묶인 뒤에도 남아
     * 주인의 기록을 볼 수 있다. 구글이 소유를 확인한 쪽만 남긴다.
     */
    public AuthResult googleLogin(String credential) {
        GoogleIdentity google = googleTokenVerifier.verify(credential);
        User user = userRepository.findByGoogleId(google.subject())
                .orElseGet(() -> linkOrSignUp(google));
        return new AuthResult(user, startLogin(user));
    }

    private User linkOrSignUp(GoogleIdentity google) {
        if (google.email() == null || !google.emailVerified()) {
            throw new ApiException(ErrorCode.GOOGLE_LOGIN_FAILED);
        }
        return userRepository.findByEmail(google.email())
                .map(existing -> {
                    // 이미 다른 구글 계정이 묶여 있다. 구글이 옛 이메일을 다른 계정에 넘긴 드문 경우다
                    if (existing.getGoogleId() != null) {
                        throw new ApiException(ErrorCode.EMAIL_ALREADY_EXISTS);
                    }
                    existing.linkGoogle(google.subject());
                    // 벌크 갱신이 영속성 컨텍스트를 비운다 — 위 변경은 그 전에 flush된다
                    refreshTokenRepository.revokeAllByUserId(existing.getId(), OffsetDateTime.now(clock));
                    return existing;
                })
                .orElseGet(() -> userRepository.save(
                        User.signUpWithGoogle(google.email(), google.subject(), nicknameOf(google))));
    }

    /** 닉네임은 구글 이름으로. 없으면 이메일 앞부분. 닉네임 규칙(1~50자)에 맞춘다. */
    private static String nicknameOf(GoogleIdentity google) {
        String name = google.name() != null && !google.name().isBlank()
                ? google.name().strip()
                : google.email().substring(0, google.email().indexOf('@'));
        return name.length() > 50 ? name.substring(0, 50) : name;
    }

    /**
     * 액세스 토큰 재발급. <b>회전(rotation)</b>한다 — 쓴 토큰은 끝나고 같은 로그인의 새 토큰이 나온다.
     *
     * <p>회전을 넣으면 "이미 끝난 토큰이 또 왔다"는 신호가 생긴다. 까닭은 둘이다. 새 토큰을 담은 답이 오다가 사라졌거나
     * (끊긴 통신, 함께 열린 두 탭), 같은 토큰을 가진 사람이 둘이다. 시간으로 가른다({@link #recover}).
     *
     * <p>한 사람의 로그인을 잇고 끝내는 일은 사용자 행을 잠가 한 번에 하나씩 한다. 그러지 않으면 재발급이 읽은 뒤에 끝난 로그아웃이나
     * 비밀번호 변경이 그 재발급이 만든 토큰을 보지 못해, 끝낸 로그인이 살아남는다.
     *
     * <p>{@code noRollbackFor}: 로그인을 끝낸 뒤에 던지는 {@code TOKEN_INVALID}가 트랜잭션을 되돌리면 끝낸 것도
     * 같이 사라진다. 이 메서드의 다른 거절은 아무것도 바꾸기 전이라 커밋해도 남는 것이 없다.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public TokenPair refresh(String rawRefreshToken) {
        String hash = opaqueTokenFactory.hash(rawRefreshToken);
        User user = refreshTokenRepository.findUserIdByTokenHash(hash)
                .flatMap(userRepository::findForUpdate)
                .orElseThrow(() -> new ApiException(ErrorCode.TOKEN_INVALID));
        // 잠금을 기다리는 사이 바뀌었을 수 있어 잠근 뒤에 읽는다
        RefreshToken token = refreshTokenRepository.findByTokenHash(hash)
                .orElseThrow(() -> new ApiException(ErrorCode.TOKEN_INVALID));
        OffsetDateTime now = OffsetDateTime.now(clock);

        if (token.isRevoked()) {
            return recover(user, token, now);
        }
        if (!token.isUsable(now)) {
            throw new ApiException(ErrorCode.TOKEN_INVALID);
        }
        token.assignLoginIfAbsent();
        UUID loginId = token.getLoginId();
        // 유예로 하나 더 내준 것이 있으면 쓰인 것만 남긴다. 둘이 나눠 쓰고 있었다면 나머지 하나가 다시 올 때 드러난다
        refreshTokenRepository.revokeLogin(user.getId(), loginId, now);
        return issueTokens(user, loginId);
    }

    /**
     * 이미 끝난 토큰이 다시 왔을 때. 그 로그인이 이어지고 있으면(살아 있는 토큰이 있으면) 끝난 지 얼마나 됐는지로 가른다.
     *
     * <ul>
     *   <li><b>유예 안</b>({@code app.jwt.reuse-grace}) — 새 토큰을 담은 답을 받지 못한 것으로 보고 하나 더 내준다. 앞서 내준 것은
     *       그대로 둔다. 잃은 것이 아니라 늦은 것이면 그것이 쿠키로 남는다. 끝난 때는 바꾸지 않아 다시 와도 유예가 늘지 않는다.</li>
     *   <li><b>유예 밖</b> — 같은 토큰을 가진 사람이 둘일 수 있다. 어느 쪽이 주인인지 모르므로 그 로그인을 끝내 다시 로그인하게
     *       한다. 같은 사람의 다른 로그인은 이 토큰과 상관이 없어 그대로 둔다.</li>
     * </ul>
     *
     * <p>로그아웃 · 비밀번호 변경으로 끝난 로그인은 살아 있는 토큰이 없어 유예 안이어도 거절한다.
     */
    private TokenPair recover(User user, RefreshToken token, OffsetDateTime now) {
        UUID loginId = token.getLoginId();
        boolean isWithinGrace = token.getRevokedAt().isAfter(now.minus(jwtProperties.reuseGrace()));
        if (loginId == null) {
            // V29 전의 서버가 끝낸 토큰. 회전한 것인지 로그아웃한 것인지, 어느 로그인이었는지 남아 있지 않아 그때의 규칙을 따른다
            if (!isWithinGrace) {
                log.warn("재발급: 로그인 번호가 없는 끝난 토큰이 다시 와 그 사용자의 로그인을 모두 끝낸다");
                refreshTokenRepository.revokeAllByUserId(user.getId(), now);
            }
            throw new ApiException(ErrorCode.TOKEN_INVALID);
        }
        if (!refreshTokenRepository.existsByUserIdAndLoginIdAndRevokedAtIsNull(user.getId(), loginId)) {
            throw new ApiException(ErrorCode.TOKEN_INVALID);
        }
        long elapsedMs = Duration.between(token.getRevokedAt(), now).toMillis();
        if (!isWithinGrace) {
            log.warn("재발급: 끝난 토큰이 {}ms 뒤에 다시 와 그 로그인을 끝낸다. loginId={}", elapsedMs, loginId);
            refreshTokenRepository.revokeLogin(user.getId(), loginId, now);
            throw new ApiException(ErrorCode.TOKEN_INVALID);
        }
        log.info("재발급: 끝난 토큰이 {}ms 뒤에 다시 와 이어 준다. loginId={}", elapsedMs, loginId);
        return issueTokens(user, loginId);
    }

    /**
     * 로그아웃. 쿠키의 리프레시 토큰이 본인 것이면 그 로그인을 끝낸다. 같은 사람의 다른 로그인(기기)은 그대로다.
     *
     * <p>쿠키는 브라우저의 모든 탭이 함께 쓴다. 다른 탭에서 다른 사람이 로그인했으면 이 요청에 그 사람의 쿠키가 실려 온다.
     * 그때는 그 사람의 로그인도 쿠키도 건드리지 않는다.
     *
     * <p>액세스 토큰은 남은 만료 시간(최대 30분) 동안 유효하다. 그 시간 창은 감수한다 —
     * 무상태를 유지하려고 JWT를 택한 것이므로 매 요청 폐기 목록을 조회하면 이유가 사라진다.
     *
     * @return 쿠키를 지워도 되는지. 다른 사람의 것일 때만 {@code false}다. 이미 폐기됐거나 모르는 토큰은 쓸모가 없으니 지운다
     */
    public boolean logout(Long userId, String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return true;
        }
        String hash = opaqueTokenFactory.hash(rawRefreshToken);
        Long owner = refreshTokenRepository.findUserIdByTokenHash(hash).orElse(null);
        if (owner == null) {
            return true;
        }
        if (!owner.equals(userId)) {
            return false;
        }
        // 진행 중인 재발급이 있으면 끝나기를 기다린다. 그것이 만든 토큰까지 함께 끝낸다
        userRepository.findForUpdate(userId).flatMap(user -> refreshTokenRepository.findByTokenHash(hash))
                .ifPresent(token -> endLogin(token, OffsetDateTime.now(clock)));
        return true;
    }

    /** 이 토큰의 로그인을 끝낸다. 쿠키의 토큰이 이미 끝난 것이어도(새 토큰을 받지 못했다) 그 로그인에 살아 있는 것은 끝낸다 */
    private void endLogin(RefreshToken token, OffsetDateTime now) {
        token.revoke(now);
        if (token.getLoginId() != null) {
            refreshTokenRepository.revokeLogin(token.getUserId(), token.getLoginId(), now);
        }
    }

    /** 새 로그인. 재발급한 토큰은 이 번호를 물려받는다 */
    private TokenPair startLogin(User user) {
        return issueTokens(user, UUID.randomUUID());
    }

    private TokenPair issueTokens(User user, UUID loginId) {
        OffsetDateTime now = OffsetDateTime.now(clock);
        String raw = opaqueTokenFactory.generate();
        refreshTokenRepository.save(RefreshToken.issue(
                user.getId(), loginId, opaqueTokenFactory.hash(raw), now.plus(jwtProperties.refreshTokenTtl())));
        // 재발급 때마다 만료가 다시 잡히므로, 계속 쓰는 사용자는 로그인이 끊기지 않는다.
        String access = jwtProvider.issueAccessToken(user.getId(), user.getEmail(), now.toInstant());
        return new TokenPair(access, jwtProvider.accessTokenTtlSeconds(), raw);
    }

    /** 가입·로그인 응답에 사용자 정보가 함께 필요하다. */
    public record AuthResult(User user, TokenPair tokens) {
    }
}
