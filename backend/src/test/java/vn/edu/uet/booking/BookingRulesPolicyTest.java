package vn.edu.uet.booking;

import static org.junit.jupiter.api.Assertions.*;

import java.time.*;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/** Policy boundary checks derived from TO-BE BR07/BR20/BR39, independent of HTTP or Docker. */
class BookingRulesPolicyTest {
    private static final ZoneId UET = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final LocalDate MONDAY = LocalDate.of(2027, 1, 4);
    private static final Instant NOW = Instant.parse("2027-01-02T00:00:00Z");

    private static Instant local(LocalDate day, int hour, int minute) {
        return day.atTime(hour, minute).atZone(UET).toInstant();
    }

    @Test void exactly48HoursAndFullOpeningDayAreAllowed() {
        Instant start = local(MONDAY, 7, 0);
        assertEquals(Duration.ofHours(48), Duration.between(NOW, start));
        assertDoesNotThrow(() -> BookingRules.validateSlot(start, local(MONDAY, 19, 0), 60, NOW, true));
    }

    @Test void oneNanosecondShortOf48HoursIsRejected() {
        ApiException error = assertThrows(ApiException.class, () -> BookingRules.validateSlot(
                local(MONDAY, 7, 0), local(MONDAY, 8, 0), 1, NOW.plusNanos(1), true));
        assertEquals("MINIMUM_48_HOURS", error.code());
    }

    @Test void finalApprovalDoesNotRequireAnother48HourNotice() {
        Instant start = local(MONDAY, 7, 0);
        assertDoesNotThrow(() -> BookingRules.validateSlot(start, local(MONDAY, 8, 0), 1,
                start.minus(Duration.ofMinutes(1)), false));
    }

    @Test void finalApprovalStillRejectsAnAlreadyStartedSlot() {
        Instant start = local(MONDAY, 7, 0);
        ApiException error = assertThrows(ApiException.class, () -> BookingRules.validateSlot(
                start, local(MONDAY, 8, 0), 1, start, false));
        assertEquals("PAST_INTERVAL", error.code());
    }

    static Stream<Arguments> operatingDays() {
        return IntStream.rangeClosed(0, 5).mapToObj(days -> Arguments.of(MONDAY.plusDays(days)));
    }
    @ParameterizedTest @MethodSource("operatingDays")
    void mondayThroughSaturdayAreAllowed(LocalDate day) {
        assertDoesNotThrow(() -> BookingRules.validateSlot(local(day, 7, 0), local(day, 19, 0), 1, NOW, true));
    }

    @Test void localSundayIsRejectedEvenWhenItsUtcDateDiffers() {
        Instant start = local(MONDAY.plusDays(6), 7, 0);
        ApiException error = assertThrows(ApiException.class, () -> BookingRules.validateSlot(
                start, start.plus(Duration.ofHours(1)), 1, NOW, true));
        assertEquals("OPERATING_HOURS", error.code());
    }

    static Stream<Arguments> invalidOperatingIntervals() {
        return Stream.of(
                Arguments.of(local(MONDAY, 6, 59), local(MONDAY, 8, 0)),
                Arguments.of(local(MONDAY, 18, 0), local(MONDAY, 19, 1)),
                Arguments.of(local(MONDAY, 18, 0), local(MONDAY.plusDays(1), 8, 0)),
                Arguments.of(local(MONDAY, 6, 0), local(MONDAY, 20, 0)));
    }
    @ParameterizedTest @MethodSource("invalidOperatingIntervals")
    void wholeIntervalMustBeWithinOneOperatingDay(Instant start, Instant end) {
        ApiException error = assertThrows(ApiException.class,
                () -> BookingRules.validateSlot(start, end, 1, NOW.minus(Duration.ofDays(1)), true));
        assertEquals("OPERATING_HOURS", error.code());
    }

    @Test void utcMidnightIsSevenAmAtUet() {
        Instant utcMidnight = Instant.parse("2027-01-04T00:00:00Z");
        assertDoesNotThrow(() -> BookingRules.validateSlot(utcMidnight, utcMidnight.plusSeconds(3600), 1, NOW, true));
        ApiException error = assertThrows(ApiException.class, () -> BookingRules.validateSlot(
                utcMidnight.minusNanos(1), utcMidnight.plusSeconds(3600), 1, NOW.minusSeconds(1), true));
        assertEquals("OPERATING_HOURS", error.code());
    }

    static Stream<Arguments> invalidIntervals() {
        Instant start = local(MONDAY, 7, 0);
        return Stream.of(Arguments.of(null, start), Arguments.of(start, null),
                Arguments.of(start, start), Arguments.of(start, start.minusSeconds(1)));
    }
    @ParameterizedTest @MethodSource("invalidIntervals")
    void absentEqualOrReversedEndpointsAreRejected(Instant start, Instant end) {
        ApiException error = assertThrows(ApiException.class, () -> BookingRules.validateSlot(start, end, 1, NOW, true));
        assertEquals("INVALID_INTERVAL", error.code());
    }

    @Test void attendeesMustBePositive() {
        ApiException error = assertThrows(ApiException.class, () -> BookingRules.validateSlot(
                local(MONDAY, 7, 0), local(MONDAY, 8, 0), 0, NOW, true));
        assertEquals("INVALID_ATTENDEES", error.code());
    }

    @Test void fifteenMinuteGapIsEnoughInBothDirections() {
        Instant start = local(MONDAY, 8, 0), end = local(MONDAY, 10, 0);
        Instant next = end.plus(Duration.ofMinutes(15));
        assertFalse(BookingRules.overlapsWithBuffer(start, end, next, next.plusSeconds(3600)));
        assertFalse(BookingRules.overlapsWithBuffer(next, next.plusSeconds(3600), start, end));
    }

    @Test void evenOneNanosecondLessThanFifteenMinuteGapConflicts() {
        Instant start = local(MONDAY, 8, 0), end = local(MONDAY, 10, 0);
        Instant next = end.plus(Duration.ofMinutes(15)).minusNanos(1);
        assertTrue(BookingRules.overlapsWithBuffer(start, end, next, next.plusSeconds(3600)));
        assertTrue(BookingRules.overlapsWithBuffer(next, next.plusSeconds(3600), start, end));
    }

    @Test void gapPolicyIsSymmetricAndIndependentOfAbsoluteDate() {
        Instant base = local(MONDAY, 8, 0);
        for (int day : new int[] {0, 1, 30, 365}) {
            Instant first = base.plus(Duration.ofDays(day));
            Instant firstEnd = first.plus(Duration.ofHours(1));
            for (int gap = -60; gap <= 30; gap++) {
                Instant second = firstEnd.plus(Duration.ofMinutes(gap));
                Instant secondEnd = second.plus(Duration.ofHours(2));
                boolean expectedConflict = gap < 15;
                assertEquals(expectedConflict, BookingRules.overlapsWithBuffer(first, firstEnd, second, secondEnd),
                        "Unexpected gap policy for " + gap + " minutes after day offset " + day);
                assertEquals(expectedConflict, BookingRules.overlapsWithBuffer(second, secondEnd, first, firstEnd),
                        "Ordering endpoints must not change the conflict decision");
            }
        }
    }

    @Test void containmentAndIdenticalIntervalsConflict() {
        Instant start = local(MONDAY, 8, 0), end = local(MONDAY, 10, 0);
        assertTrue(BookingRules.overlapsWithBuffer(start, end, start, end));
        assertTrue(BookingRules.overlapsWithBuffer(start, end, start.plusSeconds(60), end.minusSeconds(60)));
    }
}
