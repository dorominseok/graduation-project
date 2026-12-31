package com.fitness.backend.workout;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * V27 — 세트에 RIR 두 칸을 더한다(결정 기록 D-44).
 *
 * <p>있던 세트는 두 칸이 비고 나머지는 그대로인지, 행을 고쳐 쓰지 않는지, 이 칸을 모르는 서버의 INSERT도 되는지 본다. 따로 만든
 * 스키마에 V26까지 올리고 세트를 넣은 뒤 V27을 적용한다({@link ImportedMinutesMigrationTest}와 같은 방식).
 */
@SpringBootTest
class SetRirMigrationTest {

    private static final String SCHEMA = "v27_check";
    private static final String SETS = "select xmin::text as written_by, ctid::text as place, w.* from " + SCHEMA
            + ".workout_sets w order by id";

    private final DataSource dataSource;
    private final JdbcTemplate jdbc;

    @Autowired
    SetRirMigrationTest(@Value("${spring.datasource.url}") String url,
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
    @DisplayName("있던 세트는 RIR이 비고 실패로 표시되지 않는다 — 실패 세트도. 다른 값은 그대로이고 행을 고쳐 쓰지 않는다")
    void existingRowsUntouched() {
        flyway("26").migrate();
        jdbc.execute("INSERT INTO " + SCHEMA + ".users (email, password_hash, nickname) VALUES ('me@example.com', 'x', '민석')");
        jdbc.execute("INSERT INTO " + SCHEMA + ".workout_sessions (user_id, performed_on) SELECT id, '2026-12-01' FROM "
                + SCHEMA + ".users");
        jdbc.execute("INSERT INTO " + SCHEMA + ".exercises (name_ko, body_part, measure_type, equipment, primary_muscle) "
                + "VALUES ('마이그레이션 벤치', 'CHEST', 'WEIGHT_REPS', 'BARBELL', 'chest')");
        insert(1, 1, "60, 10, null, false, null, null");
        insert(1, 2, "60, 8, null, false, 10, null");      // 실패
        insert(1, 3, "20, 15, null, true, null, null");    // 워밍업
        insert(0, 1, "40, 5, null, false, 8, null");       // GTG 실패
        insert(2, 1, "null, 12, null, false, null, 72.5"); // 추가 회차, 맨몸
        List<Map<String, Object>> before = jdbc.queryForList(SETS);

        flyway("27").migrate();

        List<Map<String, Object>> after = jdbc.queryForList(SETS);
        assertThat(after).hasSize(5).allSatisfy(row -> {
            assertThat(row.remove("manual_rir")).isNull();
            assertThat(row.remove("to_failure")).isEqualTo(false);
        });
        assertThat(after).isEqualTo(before);

        // 이 칸을 모르는 서버의 저장
        insert(1, 4, "60, 7, null, false, 10, null");
        assertThat(jdbc.queryForMap("select manual_rir, to_failure from " + SCHEMA + ".workout_sets where set_no = 4"))
                .containsEntry("manual_rir", null).containsEntry("to_failure", false);
    }

    @Test
    @DisplayName("RIR은 0~4만 들어간다. 실패·워밍업 세트에도 적어 둔 값을 둘 수 있다")
    void range() {
        existingRowsUntouched();
        for (int value : new int[] {0, 1, 2, 3, 4}) {
            assertThat(jdbc.update("update " + SCHEMA + ".workout_sets set manual_rir = ?", value)).isEqualTo(6);
        }
        for (int value : new int[] {-1, 5}) {
            assertThatThrownBy(() -> jdbc.update("update " + SCHEMA + ".workout_sets set manual_rir = ?", value))
                    .isInstanceOf(DataIntegrityViolationException.class)
                    .hasMessageContaining("ck_workout_sets_manual_rir");
        }
    }

    // ── 도우미

    private Flyway flyway(String target) {
        // 옛 버전에 최신 스키마를 전제하는 종목 시드를 돌리지 않는다
        return Flyway.configure().dataSource(dataSource).schemas(SCHEMA).defaultSchema(SCHEMA)
                .createSchemas(true).locations("classpath:db/migration").target(target)
                .repeatableSqlMigrationPrefix("NOT_REPEATABLE_").load();
    }

    /** @param values 무게, 횟수, 시간, 워밍업, 실패 목표, 몸무게 */
    private void insert(int round, int setNo, String values) {
        jdbc.execute("INSERT INTO " + SCHEMA + ".workout_sets (session_id, exercise_id, round_no, set_no, weight_kg, reps, "
                + "duration_sec, is_warmup, target_reps, body_weight_kg, client_set_id) SELECT s.id, e.id, " + round + ", " + setNo
                + ", " + values + ", gen_random_uuid() FROM " + SCHEMA + ".workout_sessions s, " + SCHEMA + ".exercises e "
                + "WHERE e.name_ko = '마이그레이션 벤치'");
    }
}
