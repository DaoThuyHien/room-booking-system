package vn.edu.uet.booking;

import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;

public record QuickDemoPolicy(boolean enabled, Duration lead, Duration reminder, Duration deadline) {
    public static QuickDemoPolicy normal() {
        return new QuickDemoPolicy(false,Duration.ofHours(48),Duration.ofHours(3),Duration.ofHours(6));
    }

    static void requireIsolation(Environment env) {
        if (!env.getProperty("app.quick-demo.enabled",Boolean.class,false)) return;
        if (!"jdbc:postgresql://postgres:5432/studenthub_quick_demo".equals(env.getProperty("spring.datasource.url")) ||
            !"http://camunda:8080".equals(env.getProperty("app.workflow.rest-address")) ||
            !"http://camunda:26500".equals(env.getProperty("app.workflow.grpc-address")) ||
            !"OUTBOX".equalsIgnoreCase(env.getProperty("app.mail.mode")) ||
            !env.getProperty("app.workflow.enabled",Boolean.class,true) ||
            env.getProperty("P3A_QA_CLOCK_OFFSET_SECONDS",Long.class,0L)!=0L)
            throw new IllegalStateException("Quick demo requires its dedicated database, Compose broker, real clock and OUTBOX");
    }

    @Configuration
    static class Config {
        @Bean
        QuickDemoPolicy quickDemoPolicy(JdbcTemplate db,
            @Value("${app.quick-demo.enabled:false}") boolean enabled,
            @Value("${app.quick-demo.lead:PT3M}") Duration lead,
            @Value("${app.quick-demo.reminder:PT3M}") Duration reminder,
            @Value("${app.quick-demo.deadline:PT6M}") Duration deadline) {
            if (!enabled) return normal();
            if (!"studenthub_quick_demo".equals(db.queryForObject("select current_database()",String.class)))
                throw new IllegalStateException("Connected to the wrong database for quick demo");
            if (lead.isNegative() || lead.isZero() || reminder.isNegative() || reminder.isZero() ||
                deadline.compareTo(reminder)<=0 || !lead.equals(Duration.ofMinutes(lead.toMinutes())))
                throw new IllegalArgumentException("Demo durations must be positive, with a whole-minute lead and deadline after reminder");
            return new QuickDemoPolicy(true,lead,reminder,deadline);
        }
    }
}
