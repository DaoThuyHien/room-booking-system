package vn.edu.uet.booking;
import static org.junit.jupiter.api.Assertions.*;
import java.time.*;
import java.util.Set;
import org.junit.jupiter.api.Test;
class BusinessCalendarTest {
    Instant at(String s){return LocalDateTime.parse(s).atZone(BusinessCalendar.ZONE).toInstant();}
    BusinessCalendar c=new BusinessCalendar(Set.of(LocalDate.parse("2026-11-23")));
    @Test void saturdayOneHourThenHolidayMondaySkipped(){
        assertEquals(at("2026-11-21T17:00"),c.addWorkingHours(at("2026-11-21T16:00"),1));
        assertEquals(at("2026-11-24T09:00"),c.addWorkingHours(at("2026-11-21T16:00"),3));
        assertEquals(at("2026-11-24T12:00"),c.addWorkingHours(at("2026-11-21T16:00"),6));
    }
    @Test void ordinaryWeekend(){var normal=new BusinessCalendar(Set.of());assertEquals(at("2026-11-23T09:00"),normal.addWorkingHours(at("2026-11-21T16:00"),3));}
    @Test void boundariesAndHolidays(){assertTrue(c.isWorking(at("2026-11-21T07:00")));assertFalse(c.isWorking(at("2026-11-21T06:59:59")));assertFalse(c.isWorking(at("2026-11-21T17:00")));assertFalse(c.isWorking(at("2026-11-22T10:00")));assertFalse(c.isWorking(at("2026-11-23T10:00")));}
    @Test void outsideHoursAndSundayStartAtNextWorkday(){assertEquals(at("2026-11-24T10:00"),c.addWorkingHours(at("2026-11-22T02:00"),3));assertEquals(at("2026-11-21T10:00"),c.addWorkingHours(at("2026-11-21T02:00"),3));}
    @Test void nanosecondsPreservedAtDeadline(){assertEquals(at("2026-11-21T10:00").plusNanos(1),c.addWorkingHours(at("2026-11-21T07:00").plusNanos(1),3));}
    @Test void applicantMaySubmitOnSundayOutsideOfficeHours(){Instant now=at("2026-11-22T01:00");assertDoesNotThrow(()->BookingRules.validateSlot(at("2026-11-24T07:00"),at("2026-11-24T08:00"),10,now,true));}
    @Test void exact48HoursIncludesSundaySubmission(){Instant start=at("2026-11-24T07:00");assertDoesNotThrow(()->BookingRules.validateSlot(start,start.plusSeconds(3600),10,start.minus(Duration.ofHours(48)),true));assertThrows(ApiException.class,()->BookingRules.validateSlot(start,start.plusSeconds(3600),10,start.minus(Duration.ofHours(48)).plusNanos(1),true));}
    @Test void restartUsesSamePersistedDeadline(){Instant start=at("2026-11-21T16:00");Instant stored=c.addWorkingHours(start,6);assertEquals(stored,new BusinessCalendar(Set.of(LocalDate.parse("2026-11-23"))).addWorkingHours(start,6));}
}
