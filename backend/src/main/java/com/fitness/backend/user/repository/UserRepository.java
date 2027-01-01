package com.fitness.backend.user.repository;

import com.fitness.backend.user.domain.User;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserRepository extends JpaRepository<User, Long> {

    Optional<User> findByEmail(String email);

    boolean existsByEmail(String email);

    Optional<User> findByGoogleId(String googleId);

    /**
     * 사용자 행을 잠그고 읽는다. 이 사람의 로그인을 잇고 끝내는 일이 한 번에 하나씩 되게 한다.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.id = :id")
    Optional<User> findForUpdate(@Param("id") Long id);

    /** 비밀번호가 그대로일 때만 잠그고 읽는다. 바꾸는 중이면 끝나기를 기다렸다가 바뀐 값과 견준다 */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.id = :id and u.passwordHash = :passwordHash")
    Optional<User> findForUpdateIfPasswordIs(@Param("id") Long id, @Param("passwordHash") String passwordHash);
}
