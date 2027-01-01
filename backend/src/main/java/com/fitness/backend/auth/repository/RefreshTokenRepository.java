package com.fitness.backend.auth.repository;

import com.fitness.backend.auth.domain.RefreshToken;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RefreshTokenRepository extends JpaRepository<RefreshToken, Long> {

    Optional<RefreshToken> findByTokenHash(String tokenHash);

    /** 토큰의 주인만. 사용자를 잠그기 전에 쓴다 — 여기서 행까지 읽으면 잠근 뒤에도 그때의 것을 보게 된다. */
    @Query("select t.userId from RefreshToken t where t.tokenHash = :tokenHash")
    Optional<Long> findUserIdByTokenHash(@Param("tokenHash") String tokenHash);

    /** 그 로그인에 살아 있는 토큰이 있는지. 없으면 로그아웃했거나 이미 끝낸 로그인이다. */
    boolean existsByUserIdAndLoginIdAndRevokedAtIsNull(Long userId, UUID loginId);

    /**
     * 그 로그인의 살아 있는 리프레시 토큰을 전부 폐기한다. 같은 사람의 다른 로그인(기기)은 그대로다.
     *
     * <p>벌크 갱신이라 영속성 컨텍스트를 우회한다. 호출 후 같은 트랜잭션에서 해당
     * 엔티티를 다시 읽지 않도록 주의한다.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update RefreshToken t
               set t.revokedAt = :now
             where t.userId = :userId
               and t.loginId = :loginId
               and t.revokedAt is null
            """)
    int revokeLogin(@Param("userId") Long userId, @Param("loginId") UUID loginId, @Param("now") OffsetDateTime now);

    /**
     * 해당 사용자의 살아 있는 리프레시 토큰을 전부 폐기한다 — 모든 로그인(기기)이 끝난다.
     *
     * <p>비밀번호를 바꾸거나 구글 계정을 묶을 때 호출한다. 로그인 하나만 끝낼 때는 {@link #revokeLogin}이다.
     *
     * <p>V29 전의 서버에서 한 로그인은 번호가 없다. 끝내며 저마다 번호를 준다 — 비워 두면 그 기기가 나중에 올 때 그 서버가 끝낸 것과
     * 가릴 수 없어, 그 사이 새로 한 로그인까지 끝난다.
     *
     * <p>벌크 갱신이라 영속성 컨텍스트를 우회한다. 호출 후 같은 트랜잭션에서 해당
     * 엔티티를 다시 읽지 않도록 주의한다.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update RefreshToken t
               set t.revokedAt = :now,
                   t.loginId = coalesce(t.loginId, function('gen_random_uuid'))
             where t.userId = :userId
               and t.revokedAt is null
            """)
    int revokeAllByUserId(@Param("userId") Long userId, @Param("now") OffsetDateTime now);
}
