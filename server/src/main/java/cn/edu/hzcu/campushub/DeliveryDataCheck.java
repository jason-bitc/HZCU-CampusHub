package cn.edu.hzcu.campushub;

import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;

@Configuration(proxyBeanMethods = false)
@Profile("delivery")
class DeliveryDataCheck {
    @Bean
    @DependsOnDatabaseInitialization
    SmartInitializingSingleton verifyDeliveryContent(JdbcTemplate jdbc) {
        return () -> {
            Boolean containsFixtures = jdbc.queryForObject("""
                SELECT EXISTS(
                    SELECT 1 FROM article_version WHERE source_type = 'DEMO'
                ) OR EXISTS(
                    SELECT 1 FROM category WHERE name LIKE '%（演示）%'
                )
                """, Boolean.class);
            if (Boolean.TRUE.equals(containsFixtures)) {
                throw new IllegalStateException(
                    "交付环境发现演示数据，请使用独立的正式数据库并核对初始内容。");
            }
        };
    }
}
