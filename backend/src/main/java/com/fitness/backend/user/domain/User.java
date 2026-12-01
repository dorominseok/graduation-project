package com.fitness.backend.user.domain;

import java.math.BigDecimal;
import com.fitness.backend.common.entity.BaseTimeEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * 사용자.
 *
 * <p>비밀번호는 <b>해시만</b> 갖는다. 평문을 필드로 두면 로그·직렬화·디버거를 통해
 * 새어 나갈 경로가 생기므로 아예 저장하지 않는다.
 *
 * <p>로그인 방법은 비밀번호와 구글 둘이다. 구글로만 가입한 사람은 비밀번호가 없고,
 * 이메일로 가입한 뒤 같은 이메일의 구글로 들어오면 그때부터 구글만 남는다({@link #linkGoogle}).
 * 둘 다 없는 계정은 DB 제약({@code ck_users_login_method})이 막는다.
 */
@Entity
@Getter
@Table(name = "users")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class User extends BaseTimeEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 255)
    private String email;

    /** 구글로만 가입했으면 {@code null}. */
    @Column(name = "password_hash", length = 255)
    private String passwordHash;

    /** 구글 회원번호({@code sub}). 이메일은 바뀔 수 있어 구글 계정은 이걸로 찾는다. */
    @Column(name = "google_id", unique = true, length = 255)
    private String googleId;

    @Column(nullable = false, length = 50)
    private String nickname;

    /** 마지막으로 적은 몸무게(V25, 결정 기록 D-26). 맨몸 종목 카드의 체중 칸을 채운다. 적은 적이 없으면 null */
    @Column(name = "body_weight_kg", precision = 5, scale = 2)
    private BigDecimal bodyWeightKg;

    private User(String email, String passwordHash, String nickname) {
        this.email = email;
        this.passwordHash = passwordHash;
        this.nickname = nickname;
    }

    /** 가입. 비밀번호는 호출부가 해시해서 넘긴다 — 엔티티가 인코더를 알 필요는 없다. */
    public static User signUp(String email, String passwordHash, String nickname) {
        return new User(email, passwordHash, nickname);
    }

    /** 구글로 가입. 비밀번호 없이 구글 회원번호만 갖는다. */
    public static User signUpWithGoogle(String email, String googleId, String nickname) {
        User user = new User(email, null, nickname);
        user.googleId = googleId;
        return user;
    }

    /**
     * 이메일로 가입한 계정에 같은 이메일의 구글 계정을 묶는다. 비밀번호는 지운다 — 가입할 때 이메일 주인인지
     * 확인하지 않았으므로, 그 비밀번호를 정한 사람이 주인이라는 보장이 없다.
     */
    public void linkGoogle(String googleId) {
        this.googleId = googleId;
        this.passwordHash = null;
    }

    public boolean hasPassword() {
        return passwordHash != null;
    }

    /** 몸무게. {@code null}은 "바꾸지 않음"이다 */
    public void updateBodyWeight(BigDecimal bodyWeightKg) {
        if (bodyWeightKg != null) {
            this.bodyWeightKg = bodyWeightKg;
        }
    }

    /** 프로필 부분 수정. {@code null}은 "바꾸지 않음"이다. */
    public void updateNickname(String nickname) {
        if (nickname != null) {
            this.nickname = nickname;
        }
    }

    /** 비밀번호 변경. 가입과 마찬가지로 해시는 호출부가 만들어 넘긴다. */
    public void changePassword(String passwordHash) {
        this.passwordHash = passwordHash;
    }
}
