package vn.edu.uet.booking;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import static org.junit.jupiter.api.Assertions.*;

class HandoverWindowTest {
    private final Instant start=Instant.parse("2026-11-30T03:00:00Z");
    private final HandoverWindow window=new HandoverWindow(start.minusSeconds(1800),start.plusSeconds(1800));

    @ParameterizedTest
    @CsvSource({"15,15","20,20","30,30","60,30"})
    void capsPickupAtTheEarlierOfThirtyMinutesAndEnd(int length, int expected) {
        assertEquals(start.plusSeconds(expected*60L),HandoverWindow.pickupDeadline(start,start.plusSeconds(length*60L)));
    }

    @Test void includesTheOpeningInstantAndRejectsEarlierReceipt() {
        assertFalse(window.contains(window.opensAt().minusNanos(1)));
        assertTrue(window.contains(window.opensAt()));
    }

    @Test void includesScheduledStartAndRejectsReceiptAtExactDeadline() {
        assertTrue(window.contains(start));
        assertTrue(window.contains(start.plusSeconds(900)));
        assertFalse(window.contains(window.deadlineAt()));
        assertTrue(window.expired(window.deadlineAt()));
        assertTrue(window.expired(window.deadlineAt().plusNanos(1)));
    }
}
