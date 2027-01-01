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
import java.time.OffsetDateTime;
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
        return new AuthResult(user, issueTokens(user));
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
        return new AuthResult(user, issueTokens(user));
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
        return new AuthResult(user, issueTokens(user));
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
     * 액세스 토큰 재발급. <b>회전(rotation)</b>한다 — 쓴 토큰은 죽고 새 토큰이 나온다.
     *
     * <p>회전을 넣으면 "이미 죽은 토큰이 또 왔다"는 신호가 생긴다. 정상 클라이언트는
     * 새 토큰으로 갈아탔으므로 옛 토큰을 다시 보낼 이유가 없다. 그 신호는 <b>같은
     * 토큰을 가진 주체가 둘</b>이라는 뜻이고, 누가 도둑인지 알 수 없으므로 그 사용자의
     * 토큰을 전부 폐기해 비밀번호를 아는 쪽만 돌아오게 한다.
     *
     * <p><b>유예 창</b>: 방금 폐기된 토큰이 다시 온 경우는 공격이 아니라
     * 동시 재발급으로 본다. 액세스 토큰이 만료되는 순간 여러 요청이 함께 401을 받아
     * 재발급이 두 번 발사될 수 있고, 이 앱은 운동 중 요청이 몰려 그 상황이 잦다.
     * 동시 요청은 밀리초 단위로 붙어 오지만 탈취는 그렇지 않으므로 시간으로 가른다.
     *
     * <p>{@code noRollbackFor}: 전체 폐기 뒤에 던지는 {@code TOKEN_INVALID}가 트랜잭션을 되돌리면 폐기도
     * 같이 사라진다. 이 메서드의 다른 거절은 아무것도 바꾸기 전이라 커밋해도 남는 것이 없다.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public TokenPair refresh(String rawRefreshToken) {
        OffsetDateTime now = OffsetDateTime.now(clock);
        RefreshToken token = refreshTokenRepository.findByTokenHash(opaqueTokenFactory.hash(rawRefreshToken))
                .orElseThrow(() -> new ApiException(ErrorCode.TOKEN_INVALID));

        if (token.isRevoked()) {
            if (token.getRevokedAt().isAfter(now.minus(jwtProperties.reuseGrace()))) {
                log.debug("유예 창 안의 폐기 토큰 재사용 — 동시 재발급으로 본다. userId={}", token.getUserId());
                throw new ApiException(ErrorCode.TOKEN_INVALID);
            }
            log.warn("리프레시 토큰 재사용 감지 — 사용자 토큰 전체 폐기. userId={}", token.getUserId());
            refreshTokenRepository.revokeAllByUserId(token.getUserId(), now);
            throw new ApiException(ErrorCode.TOKEN_INVALID);
        }
        if (token.isExpired(now)) {
            throw new ApiException(ErrorCode.TOKEN_INVALID);
        }

        User user = userRepository.findById(token.getUserId())
                .orElseThrow(() -> new ApiException(ErrorCode.TOKEN_INVALID));

        token.revoke(now);
        return issueTokens(user);
    }

    /**
     * 로그아웃. 쿠키의 리프레시 토큰이 본인 것이면 폐기한다.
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
        RefreshToken token = refreshTokenRepository.findByTokenHash(opaqueTokenFactory.hash(rawRefreshToken))
                .orElse(null);
        if (token == null) {
            return true;
        }
        if (!token.getUserId().equals(userId)) {
            return false;
        }
        token.revoke(OffsetDateTime.now(clock));
        return true;
    }

    private TokenPair issueTokens(User user) {
        OffsetDateTime now = OffsetDateTime.now(clock);
        String raw = opaqueTokenFactory.generate();
        refreshTokenRepository.save(RefreshToken.issue(
                user.getId(), opaqueTokenFactory.hash(raw), now.plus(jwtProperties.refreshTokenTtl())));
        // 재발급 때마다 만료가 다시 잡히므로, 계속 쓰는 사용자는 로그인이 끊기지 않는다.
        String access = jwtProvider.issueAccessToken(user.getId(), user.getEmail(), now.toInstant());
        return new TokenPair(access, jwtProvider.accessTokenTtlSeconds(), raw);
    }

    /** 가입·로그인 응답에 사용자 정보가 함께 필요하다. */
    public record AuthResult(User user, TokenPair tokens) {
    }
}
