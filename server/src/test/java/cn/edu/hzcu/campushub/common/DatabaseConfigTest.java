package cn.edu.hzcu.campushub.common;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import static org.assertj.core.api.Assertions.*;

class DatabaseConfigTest {
    @Test void otherDatabasesAndUrlInjectionRejectedWithoutEchoingSecrets() {
        var s = new DatabaseConfig.Settings(); s.setHost("127.0.0.1"); s.setPort(3306);
        s.setUsername("test"); s.setPassword("sensitive-test-sentinel"); s.setName("other_project");
        assertThatThrownBy(s::validate).hasMessage("Database must be a dedicated CampusHub database")
                .hasMessageNotContaining("sensitive-test-sentinel");
        s.setName("campushub_dev"); s.setHost("localhost/?password=value");
        assertThatThrownBy(s::validate).hasMessage("Invalid CAMPUSHUB_DB_HOST or CAMPUSHUB_DB_PORT");
    }
    @Test void missingCredentialsFailWithoutRejectedValues() {
        var s = new DatabaseConfig.Settings(); s.setHost("127.0.0.1"); s.setPort(3306); s.setName("campushub_dev");
        assertThatThrownBy(s::validate).hasMessage("CAMPUSHUB_DB_USERNAME and CAMPUSHUB_DB_PASSWORD are required");
    }

    @Test void deliveryDatabaseIsAcceptedOnlyByDeliveryProfile() {
        var settings = new DatabaseConfig.Settings();
        settings.setHost("127.0.0.1");
        settings.setPort(3306);
        settings.setUsername("test");
        settings.setPassword("sensitive-test-sentinel");
        settings.setName("campushub_delivery");
        settings.validate();

        var environment = new MockEnvironment();
        var config = new DatabaseConfig();
        environment.setActiveProfiles("demo");
        assertThatThrownBy(() -> config.dataSource(settings, environment))
                .hasMessageContaining("requires the dedicated delivery database");

        settings.setName("campushub_test");
        environment.setActiveProfiles("delivery");
        assertThatThrownBy(() -> config.dataSource(settings, environment))
                .hasMessageContaining("requires the dedicated delivery database");
    }
}
