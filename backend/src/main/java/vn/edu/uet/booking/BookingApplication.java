package vn.edu.uet.booking;

import java.time.Clock;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.annotation.EnableScheduling;

// Only the PostgreSQL-backed bearer authentication is enabled; no generated in-memory account.
@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
@EnableScheduling
public class BookingApplication {
    public static void main(String[] args) {
        var application=new SpringApplication(BookingApplication.class);
        application.addInitializers(context->QuickDemoPolicy.requireIsolation(context.getEnvironment()));
        application.run(args);
    }
    @Bean Clock clock() { return Clock.systemUTC(); }
}
