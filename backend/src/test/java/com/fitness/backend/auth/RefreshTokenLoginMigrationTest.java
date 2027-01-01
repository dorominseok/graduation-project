package com.fitness.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * V29 — 리프레시 토큰에 로그인 번호 칸을 더한다(결정 기록 D-56).
 *
 * <p>있던 행이 그대로인지(고쳐 쓰지 않는지), 이 칸을 모르는 서버의 로그인 · 재발급도 되는지 본다. 따로 만든 스키마에 V28까지 올리고
 * 행을 넣은 뒤 V29를 적용한다.
 */
@SpringBootTest
class RefreshTokenLoginMigrationTest {

    private static final String SCHEMA = "v29_check";
    private static final String TOKENS = "select xmin::text as written_by, ctid::text as place, t.* from " + SCHEMA
            + ".refresh_tokens t order by id";

    private final DataSource dataSource;
    private final JdbcTemplate jdbc;

    @Autowired
    RefreshTokenLoginMigrationTest(@Value("${spring.datasource.url}") String url,
                                   @Value("${spring.datasource.username}") String username,
                                   @Value("${spring.datasource.password}") String password) {
        this.dataSource = new DriverManagerDataSource(url, username, password);
        this.jdbc = new JdbcTemplate(dataSource);
    }

    @BeforeEach
    @AfterEach
    void dropSchema() throws SQLException {
        try (Connection c = dataSource.getConnection(); Statement st = c.createStatement()) {
            st.execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        }
    }

    @Test
    @DisplayName("있던 로그인은 번호가 빈 채로 남고, 다른 값은 그대로이며 행을 고쳐 쓰지 않는다")
    void existingTokensAreUntouched() {
        flyway("28").migrate();
        jdbc.execute("insert into " + SCHEMA + ".users (id, email, nickname, password_hash) values "
                + "(1, 'a@example.com', '가', 'hash'), (2, 'b@example.com', '나', 'hash')");
        insert(1, "phone", "null");
        insert(1, "pc", "null");
        insert(1, "ended", "now() - interval '1 day'");
        insert(2, "other", "null");
        List<Map<String, Object>> before = jdbc.queryForList(TOKENS);

        flyway("29").migrate();

        List<Map<String, Object>> after = jdbc.queryForList(TOKENS);
        assertThat(after).hasSize(4).allSatisfy(row -> {
            assertThat(row).containsKey("login_id");
            assertThat(row.remove("login_id")).isNull();
        });
        assertThat(after).isEqualTo(before);
    }

    @Test
    @DisplayName("이 칸을 모르는 서버로 되돌려도 로그인 · 재발급 · 모두 끝내기가 되고, 번호가 있던 행과 섞여도 된다")
    void olderServerKeepsWorking() {
        existingTokensAreUntouched();
        UUID login = UUID.randomUUID();
        jdbc.update("update " + SCHEMA + ".refresh_tokens set login_id = ? where token_hash = 'phone'", login);

        // 옛 서버의 재발급: 쓴 행을 끝내고 번호 없이 새 행을 넣는다
        jdbc.update("update " + SCHEMA + ".refresh_tokens set user_id = 1, expires_at = expires_at, revoked_at = now() where token_hash = 'phone'");
        insert(1, "phone-next", "null");
        assertThat(jdbc.queryForObject("select login_id from " + SCHEMA + ".refresh_tokens where token_hash = 'phone'", UUID.class))
                .isEqualTo(login);
        assertThat(jdbc.queryForObject("select login_id from " + SCHEMA + ".refresh_tokens where token_hash = 'phone-next'", UUID.class))
                .isNull();

        int ended = jdbc.update("update " + SCHEMA + ".refresh_tokens set revoked_at = now() where user_id = 1 and revoked_at is null");
        assertThat(ended).isEqualTo(2);
    }

    // ── 도우미

    private Flyway flyway(String target) {
        // 옛 버전에 최신 스키마를 전제하는 종목 시드를 돌리지 않는다
        return Flyway.configure().dataSource(dataSource).schemas(SCHEMA).defaultSchema(SCHEMA)
                .createSchemas(true).locations("classpath:db/migration").target(target)
                .repeatableSqlMigrationPrefix("NOT_REPEATABLE_").load();
    }

    private void insert(long userId, String tokenHash, String revokedAt) {
        jdbc.update("insert into " + SCHEMA + ".refresh_tokens (user_id, token_hash, expires_at, revoked_at) "
                + "values (?, ?, now() + interval '14 days', " + revokedAt + ")", userId, tokenHash);
    }
}
