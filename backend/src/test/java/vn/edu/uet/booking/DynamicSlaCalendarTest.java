package vn.edu.uet.booking;

import static org.junit.jupiter.api.Assertions.*;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Set;
import org.junit.jupiter.api.Test;

class DynamicSlaCalendarTest {
    private static Instant at(String time) {
        return LocalDateTime.parse(time).atZone(BusinessCalendar.ZONE).toInstant();
    }

    @Test void mondayAtOpeningUsesSaturdayAsLastReviewOpportunity() {
        var calendar = new BusinessCalendar(Set.of());
        var use = at("2026-12-07T07:00");
        var safe = calendar.beforeWorking(use,Duration.ofMinutes(30));
        assertEquals(at("2026-12-05T16:30"),safe);
        assertEquals(at("2026-12-05T17:00"),calendar.reviewCutoff(use));
        assertEquals(Duration.ofHours(7),calendar.workingTime(at("2026-12-05T10:00"),use));
        assertEquals(Duration.ofHours(1),calendar.workingTime(at("2026-12-05T16:00"),use));
        assertEquals(Duration.ofMinutes(30),calendar.workingTime(safe,use));
        assertEquals(Duration.ofMinutes(15),calendar.workingTime(at("2026-12-05T16:45"),use));
        assertEquals(Duration.ZERO,calendar.workingTime(at("2026-12-06T07:00"),use));
    }

    @Test void carriesHoursAcrossSundayAndConsecutiveHolidays() {
        var calendar = new BusinessCalendar(Set.of(LocalDate.parse("2026-12-07"),LocalDate.parse("2026-12-08")));
        var start = at("2026-12-05T15:00");
        assertEquals(at("2026-12-09T08:00"),calendar.addWorkingHours(start,3));
        assertEquals(at("2026-12-09T11:00"),calendar.addWorkingHours(start,6));
        assertEquals(at("2026-12-09T14:00"),calendar.addWorkingHours(start,9));
        var expiry = at("2026-12-09T15:00");
        assertEquals(expiry,calendar.addWorkingHours(start,10));
        assertEquals(at("2026-12-09T12:00"),calendar.beforeWorking(expiry,Duration.ofHours(3)));
        assertEquals(Duration.ofHours(8),calendar.workingTime(at("2026-12-05T17:00"),expiry));
        assertEquals(at("2026-12-05T16:45"),calendar.beforeWorking(at("2026-12-09T07:15"),Duration.ofMinutes(30)));
    }

    @Test void countsOnlyTheAvailablePartOfTheLastDay() {
        var calendar = new BusinessCalendar(Set.of());
        assertEquals(at("2026-12-07T12:00"),calendar.reviewCutoff(at("2026-12-07T12:00")));
        assertEquals(at("2026-12-07T17:00"),calendar.reviewCutoff(at("2026-12-07T18:00")));
        assertEquals(at("2026-12-07T07:00"),calendar.beforeWorking(at("2026-12-07T07:30"),Duration.ofMinutes(30)));
    }
}
