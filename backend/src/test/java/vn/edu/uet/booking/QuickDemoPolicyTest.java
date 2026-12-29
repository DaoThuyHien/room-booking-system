package vn.edu.uet.booking;

import static org.junit.jupiter.api.Assertions.*;
import java.time.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class QuickDemoPolicyTest {
    @Test void normalDefaultsKeepLeadAndOperatingHours() {
        var start=Instant.parse("2026-12-01T14:00:00Z"); // 21:00 in Vietnam
        assertThrows(ApiException.class,
            ()->BookingRules.validateSlot(start,start.plusSeconds(600),20,start.minusSeconds(190),true));
        assertThrows(ApiException.class,
            ()->BookingRules.validateSlot(start,start.plusSeconds(600),20,start.minus(Duration.ofDays(3)),true));
    }

    @Test void quickConfigurationMustIdentifyIsolatedDatabaseBrokerAndRealClock() {
        var env=new MockEnvironment().withProperty("app.quick-demo.enabled","true");
        assertThrows(IllegalStateException.class,()->QuickDemoPolicy.requireIsolation(env));
        env.withProperty("spring.datasource.url","jdbc:postgresql://postgres:5432/studenthub_quick_demo")
            .withProperty("app.workflow.rest-address","http://camunda:8080")
            .withProperty("app.workflow.grpc-address","http://camunda:26500")
            .withProperty("app.mail.mode","OUTBOX");
        assertDoesNotThrow(()->QuickDemoPolicy.requireIsolation(env));
        env.withProperty("P3A_QA_CLOCK_OFFSET_SECONDS","30");
        assertThrows(IllegalStateException.class,()->QuickDemoPolicy.requireIsolation(env));
        env.withProperty("P3A_QA_CLOCK_OFFSET_SECONDS","0").withProperty("app.mail.mode","SMTP");
        assertThrows(IllegalStateException.class,()->QuickDemoPolicy.requireIsolation(env));
    }

    @Test void quickLeadPassesAtNightButStillRejectsInvalidIntervals() {
        var start=Instant.parse("2026-12-01T14:00:00Z");
        var policy=new QuickDemoPolicy(true,Duration.ofMinutes(3),Duration.ofMinutes(3),Duration.ofMinutes(6));
        assertDoesNotThrow(()->BookingRules.validateSlot(start,start.plusSeconds(600),20,start.minusSeconds(180),true,policy));
        assertThrows(ApiException.class,()->BookingRules.validateSlot(start,start.plusSeconds(600),20,start.minusSeconds(179),true,policy));
        assertThrows(ApiException.class,()->BookingRules.validateSlot(start,start,20,start.minusSeconds(180),true,policy));
    }
}
