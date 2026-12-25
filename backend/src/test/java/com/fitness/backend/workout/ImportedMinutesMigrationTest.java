package com.fitness.backend.workout;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * V26 — 하루 보정값에 들어 있던 가져온 일지의 시간을 회차로 옮긴다(결정 기록 D-29).
 *
 * <p>누구의 시간인지 분명할 때만 옮기고, 나머지 날과 세트는 건드리지 않는지 본다. 따로 만든 스키마에 V25까지 올리고
 * 옛 모양의 데이터를 넣은 뒤 V26을 적용한다({@link DailyRecordMigrationTest}와 같은 방식).
 */
@SpringBootTest
class ImportedMinutesMigrationTest {

    private static final String SCHEMA = "v26_check";
    private static final String IMPORTED = "'7d444840-9dc0-5%s-8245-5ffdce74fad2'";
    private static final String MANUAL = "'7d444840-9dc0-4%s-8245-5ffdce74fad2'";

    private final DataSource dataSource;
    private int nextSet;

    @Autowired
    ImportedMinutesMigrationTest(@Value("${spring.datasource.url}") String url,
                                 @Value("${spring.datasource.username}") String username,
                                 @Value("${spring.datasource.password}") String password) {
        this.dataSource = new DriverManagerDataSource(url, username, password);
    }

    @BeforeEach
    @AfterEach
    void dropSchema() throws SQLException {
        try (Connection c = dataSource.getConnection(); Statement st = c.createStatement()) {
            st.execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        }
    }

    @Test
    @DisplayName("가져온 회차가 1회차뿐인 날만 옮긴다. 여럿이거나, 직접 기록만 있거나, 보정값이 없는 날은 그대로")
    void movesOnlyWhenClear() throws SQLException {
        flyway("25").migrate();
        try (Connection c = dataSource.getConnection(); Statement st = c.createStatement()) {
            c.setSchema(SCHEMA);
            st.execute("INSERT INTO users (email, password_hash, nickname) VALUES ('me@example.com', 'x', '민석')");
            st.execute("INSERT INTO exercises (name_ko, body_part, measure_type, equipment, primary_muscle) "
                    + "VALUES ('마이그레이션 벤치', 'CHEST', 'WEIGHT_REPS', 'BARBELL', 'chest')");
            day(st, "2026-12-01", 3600, "1i", "1i");       // 가져온 회차 하나
            day(st, "2026-12-02", 3600, "1i", "2m", "0m"); // 그 뒤에 직접 기록한 회차와 GTG
            day(st, "2026-12-03", 6000, "1i", "2i");       // 둘 — 합인지 첫 일지의 것인지 모른다
            day(st, "2026-12-04", 3000, "1m");             // 직접 기록한 날의 보정값
            day(st, "2026-12-05", null, "1m", "2i");       // 기록이 있던 날에 가져옴
            day(st, "2026-12-06", 3600, "2i");             // 처음 가져온 1회차를 지운 날
        }

        flyway(null).migrate();

        try (Connection c = dataSource.getConnection(); Statement st = c.createStatement()) {
            c.setSchema(SCHEMA);
            assertThat(rows(st, "SELECT performed_on || ' ' || coalesce(duration_override_sec::text, '-') || ' ' "
                    + "|| coalesce(array_to_string(imported_minutes, ','), '-') FROM workout_sessions ORDER BY performed_on"))
                    .containsExactly("2026-12-01 - 1:60", "2026-12-02 - 1:60", "2026-12-03 6000 -",
                            "2026-12-04 3000 -", "2026-12-05 - -", "2026-12-06 3600 -");
            assertThat(rows(st, "SELECT count(*)::text FROM workout_sets")).containsExactly("11");
        }
    }

    // ── 도우미

    private Flyway flyway(String target) {
        var config = Flyway.configure().dataSource(dataSource).schemas(SCHEMA).defaultSchema(SCHEMA)
                .createSchemas(true).locations("classpath:db/migration");
        if (target != null) {
            // 옛 버전까지만 올릴 때는 최신 스키마를 전제하는 종목 시드를 돌리지 않는다
            config.target(target).repeatableSqlMigrationPrefix("NOT_REPEATABLE_");
        }
        return config.load();
    }

    /** @param sets "회차"에 가져온 세트면 i, 직접 기록한 세트면 m을 붙인 것 */
    private void day(Statement st, String date, Integer overrideSec, String... sets) throws SQLException {
        st.execute("INSERT INTO workout_sessions (user_id, performed_on, duration_override_sec) SELECT id, '" + date + "', "
                + overrideSec + " FROM users");
        for (String set : sets) {
            String id = (set.endsWith("i") ? IMPORTED : MANUAL).formatted("%03x".formatted(++nextSet));
            st.execute("INSERT INTO workout_sets (session_id, exercise_id, round_no, set_no, weight_kg, reps, client_set_id) "
                    + "SELECT s.id, e.id, " + set.charAt(0) + ", 1, 60, 10, " + id + " FROM workout_sessions s, exercises e "
                    + "WHERE s.performed_on = '" + date + "' AND e.name_ko = '마이그레이션 벤치'");
        }
    }

    private static List<String> rows(Statement st, String sql) throws SQLException {
        List<String> values = new ArrayList<>();
        try (ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                values.add(rs.getString(1));
            }
        }
        return values;
    }
}
