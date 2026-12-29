package vn.edu.uet.booking;

import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static vn.edu.uet.booking.BookingMode.*;

class BookingModeTest {
    private final Instant now = instant("23T15:00");
    private static Instant instant(String wall) {
        return OffsetDateTime.parse("2026-11-" + wall + "+07:00").toInstant();
    }
    private BookingMode.Slot slot(String from, String until) {
        return new Slot(instant(from), instant(until));
    }
    private List<Slot> plan(BookingMode mode, String from, String until) {
        return mode.sessions(instant(from), instant(until), 30, now, true);
    }
    @Test void dailyExpansionAndExactNotice() {
        assertEquals(List.of(slot("25T15:00","25T19:00")),plan(SINGLE_DAY,"25T15:00","25T19:00"));
        assertEquals(List.of(slot("25T15:00","25T19:00"),slot("26T07:00","26T19:00"),slot("27T07:00","27T10:00")),
            plan(CONSECUTIVE_DAYS,"25T15:00","27T10:00"));
        assertEquals(List.of(slot("25T15:00","25T16:03"),slot("26T15:00","26T16:03")),
            plan(DAILY_WINDOW,"25T15:00","26T16:03"));
    }
    @Test void invalidBoundaries() {
        for (var mode : List.of(DAILY_WINDOW, CONSECUTIVE_DAYS)) {
            for (var pair : List.of(List.of("25T14:59","26T18:00"), List.of("25T15:00","25T18:00"),
                    List.of("27T09:00","30T09:30"), List.of("27T06:59","28T18:00"),
                    List.of("27T09:00","28T19:01"),List.of("27T19:00","28T10:00"),
                    List.of("27T09:00","28T07:00")))
                assertThrows(ApiException.class,()->plan(mode,pair.getFirst(),pair.getLast()));
        }
        assertThrows(ApiException.class,()->plan(DAILY_WINDOW,"27T15:00","28T10:00"));
        assertThrows(ApiException.class,()->plan(SINGLE_DAY,"27T15:00","28T17:00"));
    }
}
