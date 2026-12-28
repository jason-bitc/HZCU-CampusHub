package cn.edu.hzcu.campushub.common;

import java.util.stream.IntStream;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.assertj.core.api.Assertions.assertThat;

/** The demo profile includes the V2 fixtures. Keep the approved ceiling independent of the database. */
public final class MigrationAssertions {
    private static final int LAST_REVIEWED_VERSION = 20;
    private MigrationAssertions() {}

    public static void assertDemoHistory(JdbcTemplate db) {
        var actual = db.queryForList(
                "SELECT version FROM flyway_schema_history WHERE success=TRUE ORDER BY installed_rank",
                String.class);
        assertThat(actual).containsExactlyElementsOf(
                IntStream.rangeClosed(1, LAST_REVIEWED_VERSION).mapToObj(Integer::toString).toList());
    }
}
