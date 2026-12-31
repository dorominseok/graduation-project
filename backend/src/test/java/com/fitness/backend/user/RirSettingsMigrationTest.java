package com.fitness.backend.user;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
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
 * V28 — 사용자에 RIR 설정 두 칸을 더한다(결정 기록 D-48).
 *
 * <p>있던 계정에 기본값이 들어가고 나머지는 그대로인지, 행을 고쳐 쓰지 않는지, 이 칸을 모르는 서버의 가입·수정도 되는지 본다. 따로
 * 만든 스키마에 V27까지 올리고 계정을 넣은 뒤 V28을 적용한다.
 */
@SpringBootTest
class RirSettingsMigrationTest {

    private static final String SCHEMA = "v28_check";
    private static final String USERS = "select xmin::text as written_by, ctid::text as place, u.* from " + SCHEMA
            + ".users u order by id";

    private final DataSource dataSource;
    private final JdbcTemplate jdbc;

    @Autowired
    RirSettingsMigrationTest(@Value("${spring.datasource.url}") String url,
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
    @DisplayName("있던 계정은 빠른 입력이 켜지고 직전 RIR 참고는 꺼진다. 다른 값은 그대로이고 행을 고쳐 쓰지 않는다")
    void existingAccountsGetDefaults() {
        flyway("27").migrate();
        insert("me@example.com", "'hash', null, 72.5");
        insert("google@example.com", "null, 'google-id', null");
        List<Map<String, Object>> before = jdbc.queryForList(USERS);

        flyway("28").migrate();

        List<Map<String, Object>> after = jdbc.queryForList(USERS);
        assertThat(after).hasSize(2).allSatisfy(row -> {
            assertThat(row.remove("rir_quick_input")).isEqualTo(true);
            assertThat(row.remove("rir_last_reference")).isEqualTo(false);
        });
        assertThat(after).isEqualTo(before);
    }

    @Test
    @DisplayName("이 칸을 모르는 서버로 되돌려도 가입과 수정이 되고, 바꿔 둔 설정은 남는다")
    void olderServerKeepsWorking() {
        existingAccountsGetDefaults();
        jdbc.update("update " + SCHEMA + ".users set rir_quick_input = false, rir_last_reference = true where email = 'me@example.com'");

        insert("new@example.com", "'hash', null, null");
        jdbc.update("update " + SCHEMA + ".users set nickname = '바꿈', body_weight_kg = 70 where email = 'me@example.com'");

        assertThat(settings("new@example.com")).containsEntry("rir_quick_input", true).containsEntry("rir_last_reference", false);
        assertThat(settings("me@example.com")).containsEntry("rir_quick_input", false).containsEntry("rir_last_reference", true);
    }

    // ── 도우미

    private Flyway flyway(String target) {
        // 옛 버전에 최신 스키마를 전제하는 종목 시드를 돌리지 않는다
        return Flyway.configure().dataSource(dataSource).schemas(SCHEMA).defaultSchema(SCHEMA)
                .createSchemas(true).locations("classpath:db/migration").target(target)
                .repeatableSqlMigrationPrefix("NOT_REPEATABLE_").load();
    }

    /** @param values 비밀번호, 구글 계정, 몸무게 */
    private void insert(String email, String values) {
        jdbc.execute("INSERT INTO " + SCHEMA + ".users (email, nickname, password_hash, google_id, body_weight_kg) VALUES ('"
                + email + "', '민석', " + values + ")");
    }

    private Map<String, Object> settings(String email) {
        return jdbc.queryForMap("select rir_quick_input, rir_last_reference from " + SCHEMA + ".users where email = ?", email);
    }
}
