package vn.edu.uet.booking;

import static org.junit.jupiter.api.Assertions.*;

import java.time.*;
import java.util.Set;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;

class WorkingCalendarEdgesTest {
    private static final LocalDate MONDAY = LocalDate.parse("2026-12-07");
    private static final BusinessCalendar WEEK = new BusinessCalendar(Set.of());

    private static Instant at(LocalDate day, String time) {
        return day.atTime(LocalTime.parse(time)).atZone(BusinessCalendar.ZONE).toInstant();
    }

    private static Instant at(String dateTime) {
        return LocalDateTime.parse(dateTime).atZone(BusinessCalendar.ZONE).toInstant();
    }

    static Stream<Arguments> weekBoundaries() {
        return IntStream.range(0, 7).boxed().flatMap(day ->
            Stream.of("06:59", "07:00", "16:59", "17:00", "22:00")
                .map(time -> Arguments.of(MONDAY.plusDays(day), time)));
    }

    @ParameterizedTest
    @MethodSource("weekBoundaries")
    void checksOpeningCutoffAndEverySlaCheckpointOnAllSevenDays(LocalDate day, String time) {
        var dayOfWeek = day.getDayOfWeek();
        boolean sunday = dayOfWeek == DayOfWeek.SUNDAY;
        var current = at(day,time);
        assertEquals(!sunday && (time.equals("07:00") || time.equals("16:59")),WEEK.isWorking(current));

        var following = day.plusDays(dayOfWeek == DayOfWeek.SATURDAY ? 2 : 1);
        var prior = day.minusDays(dayOfWeek == DayOfWeek.MONDAY ? 2 : 1);
        var cutoff = sunday || time.compareTo("07:00") <= 0
            ? at(prior,"17:00") : at(day,time.equals("16:59") ? time : "17:00");
        assertEquals(cutoff,WEEK.reviewCutoff(current));

        for (int checkpoint : new int[]{3,6,9,10}) {
            boolean atCloseOrLater = time.compareTo("17:00") >= 0;
            boolean oneMinuteBeforeClose = time.equals("16:59") && !sunday;
            Instant startingDay = at(sunday || atCloseOrLater || oneMinuteBeforeClose ? following : day,"07:00");
            var due = startingDay.plus(Duration.ofHours(checkpoint));
            if (oneMinuteBeforeClose) due = due.minusSeconds(60);
            assertEquals(due,WEEK.addWorkingHours(current,checkpoint),"Checkpoint " + checkpoint + "h");
            assertEquals(Duration.ofHours(checkpoint),WEEK.workingTime(current,due));
        }
    }

    @ParameterizedTest
    @CsvSource({
        "07:00, 2026-12-05T16:30, 2026-12-05T17:00, 0",
        "07:15, 2026-12-05T16:45, 2026-12-07T07:15, 900",
        "07:29, 2026-12-05T16:59, 2026-12-07T07:29, 1740",
        "07:30, 2026-12-07T07:00, 2026-12-07T07:30, 1800",
        "08:00, 2026-12-07T07:30, 2026-12-07T08:00, 3600"
    })
    void calculatesMondayMorningAgainstActualWorkingTime(String useTime, String safe, String cutoff, long sundayRemaining) {
        var use = at(MONDAY,useTime);
        assertEquals(at(safe),WEEK.beforeWorking(use,Duration.ofMinutes(30)));
        assertEquals(at(cutoff),WEEK.reviewCutoff(use));
        assertEquals(Duration.ofSeconds(sundayRemaining),WEEK.workingTime(at("2026-12-06T07:00"),use));
    }

    @ParameterizedTest
    @CsvSource({"16:44:59,1801","16:45:00,1800","16:45:01,1799"})
    void countsToTheSecondAcrossTwoWorkingDays(String saturdayTransfer, long seconds) {
        assertEquals(Duration.ofSeconds(seconds),
            WEEK.workingTime(at("2026-12-05T" + saturdayTransfer),at("2026-12-07T07:15")));
    }

    @ParameterizedTest
    @CsvSource({
        "2026-12-04T16:59, 2026-12-05T09:59, 2026-12-05T12:59, 2026-12-05T15:59, 2026-12-05T16:59",
        "2026-12-05T15:00, 2026-12-09T08:00, 2026-12-09T11:00, 2026-12-09T14:00, 2026-12-09T15:00",
        "2026-12-06T22:00, 2026-12-09T10:00, 2026-12-09T13:00, 2026-12-09T16:00, 2026-12-09T17:00",
        "2026-12-08T07:00, 2026-12-09T10:00, 2026-12-09T13:00, 2026-12-09T16:00, 2026-12-09T17:00"
    })
    void carriesSlaAcrossNightSundayAndConsecutiveHolidays(String start, String three, String six, String nine, String ten) {
        var calendar = new BusinessCalendar(Set.of(MONDAY, MONDAY.plusDays(1)));
        assertEquals(at(three),calendar.addWorkingHours(at(start),3));
        assertEquals(at(six),calendar.addWorkingHours(at(start),6));
        assertEquals(at(nine),calendar.addWorkingHours(at(start),9));
        assertEquals(at(ten),calendar.addWorkingHours(at(start),10));
    }
}
