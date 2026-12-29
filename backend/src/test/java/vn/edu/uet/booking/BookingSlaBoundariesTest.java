package vn.edu.uet.booking;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.jdbc.core.JdbcTemplate;
import vn.edu.uet.booking.mail.MailConfiguration;

class BookingSlaBoundariesTest {
    private static final long REQUEST = 1L;
    private static final User STUDENT = new User(10,"","","","STUDENT");
    private static final User SIGNER = new User(20,"","","","ADVISOR");
    private static final String TOKEN = "test-token";
    private static final Map<String,Object> RESULT = Map.of("id",REQUEST);

    private static OffsetDateTime local(String value) {
        return LocalDateTime.parse(value).atZone(BusinessCalendar.ZONE).toOffsetDateTime();
    }

    private static Instant at(String value) { return local(value).toInstant(); }

    @ParameterizedTest
    @CsvSource({
        "2026-12-07T06:59, 2026-12-09T07:00, false",
        "2026-12-08T07:00, 2026-12-10T17:00, false",
        "2026-12-09T16:59, 2026-12-11T17:00, false",
        "2026-12-10T17:00, 2026-12-12T18:00, false",
        "2026-12-11T22:00, 2026-12-14T07:00, true",
        "2026-12-12T07:00, 2026-12-14T07:00, true",
        "2026-12-13T07:00, 2026-12-15T07:00, false",
        "2026-12-05T07:00, 2026-12-07T07:15, true",
        "2026-12-05T07:00, 2026-12-07T07:29, true",
        "2026-12-05T07:00, 2026-12-07T07:30, false",
        "2026-12-05T07:00, 2026-12-07T08:00, false",
        "2026-12-04T16:29:59, 2026-12-07T07:00, false",
        "2026-12-04T16:30:00, 2026-12-07T07:00, false",
        "2026-12-04T16:30:01, 2026-12-07T07:00, true"
    })
    void registrationWarnsOnlyWhenTheActualWorkingBudgetFallsBelowThirtyMinutes(String registration, String roomUse,
                                                                               boolean warned) {
        var fixture = new Fixture(registration);
        var withoutAcknowledgment = booking(roomUse,false);
        if (warned) {
            var risk = assertThrows(ApiException.class, () -> fixture.service.submit(STUDENT,withoutAcknowledgment));
            assertEquals("PDT_REVIEW_TIME_RISK",risk.code());
            verify(fixture.representatives,never()).save(anyLong(),any());
            assertEquals(RESULT,fixture.service.submit(STUDENT,booking(roomUse,true)));
        } else {
            assertEquals(RESULT,fixture.service.submit(STUDENT,withoutAcknowledgment));
        }
    }

    @Test
    void acknowledgmentCannotOverrideInsufficientTimeWhenSaturdayIsAHoliday() {
        var fixture = new Fixture("2026-12-04T16:30:01");
        fixture.holidays("2026-12-05");
        var exception = assertThrows(ApiException.class,
            () -> fixture.service.submit(STUDENT,booking("2026-12-07T07:00",true)));
        assertEquals("PDT_REVIEW_TIME_UNAVAILABLE",exception.code());
    }

    @ParameterizedTest
    @CsvSource({
        "2026-12-05T16:44:59, 2026-12-05T16:45, true",
        "2026-12-05T16:45:00, 2026-12-05T16:45, false",
        "2026-12-05T16:45:01, 2026-12-05T16:45, false",
        "2026-12-05T16:44:58, 2026-12-05T16:44:59, true",
        "2026-12-05T16:44:59, 2026-12-05T16:44:59, false"
    })
    void decisionUsesTheEarlierExclusiveBoundaryOfTokenAndConfirmation(String action, String tokenEnd, boolean allowed) {
        var fixture = new Fixture(action);
        fixture.pendingConfirmation("2026-12-07T07:15","2026-12-05T16:45",true);
        fixture.token(tokenEnd);
        if (allowed) {
            assertEquals(RESULT,fixture.service.confirm(SIGNER,REQUEST,TOKEN,true,null));
            verify(fixture.db).update("update confirmation_tokens set used_at=? where id=?",Timestamp.from(at(action)),2L);
        } else {
            var expired = assertThrows(ApiException.class, () -> fixture.service.confirm(SIGNER,REQUEST,TOKEN,true,null));
            assertEquals(409,expired.status());
            verify(fixture.db,never()).update(eq("update confirmation_tokens set used_at=? where id=?"),any(),any());
        }
    }

    @ParameterizedTest
    @MethodSource("confirmationHours")
    void validLevelOneConfirmationIsIndependentOfPdtOfficeHours(LocalDate day, String time) {
        var fixture = new Fixture(day + "T" + time);
        fixture.pendingConfirmation("2026-12-22T14:00","2026-12-21T15:00",true);
        var action = at(day + "T" + time);
        fixture.row.put("confirmationFirstDeliveredAt",action.minus(Duration.ofHours(7)));
        fixture.row.put("confirmationExpiresAt",action.plus(Duration.ofHours(17)));
        fixture.token(day.atTime(LocalTime.parse(time)).plusHours(1).toString());
        assertEquals(RESULT,fixture.service.confirm(SIGNER,REQUEST,TOKEN,true,null));
    }

    static Stream<Arguments> confirmationHours() {
        return WorkingCalendarEdgesTest.weekBoundaries();
    }

    @Test
    void workerExpiresAConfirmationAfterAHolidayMovesTheCutoffBeforeTheOldTimer() {
        var fixture = new Fixture("2026-12-04T17:01");
        fixture.pendingConfirmation("2026-12-07T07:00","2026-12-05T16:30",true);
        fixture.holidays("2026-12-05");
        when(fixture.db.query(argThat((String sql) -> sql != null && sql.contains("business_holidays") &&
            sql.contains("confirmation_expires_at at time zone")),eq(Db.MAP))).thenReturn(List.of(fixture.row));

        fixture.service.reconcileConfirmationExpiry();

        assertEquals("EXPIRED",fixture.row.get("status"));
        verify(fixture.db).update("update booking_requests set status=? where id=?","EXPIRED",REQUEST);
    }

    @Test
    void reviewWorkerReschedulesAllPendingCheckpointsWhenAnInterveningDayBecomesAHoliday() {
        var fixture = new Fixture("2026-12-07T15:01");
        fixture.row.putAll(Map.of("id",REQUEST,"status","PENDING_REVIEW","startAt",at("2026-12-09T18:00"),
            "reviewStartedAt",at("2026-12-07T15:00"),"pdtRemindAt",at("2026-12-08T08:00"),
            "pdtRemindSixAt",at("2026-12-08T11:00"),"pdtRemindNineAt",at("2026-12-08T14:00"),
            "pdtOverdueAt",at("2026-12-08T15:00"),"pdtUrgentAt",at("2026-12-08T12:00")));
        fixture.holidays("2026-12-08");

        assertEquals(at("2026-12-09T08:00"),fixture.service.workflowPdtReminder(REQUEST));
        assertEquals(at("2026-12-09T08:00"),fixture.row.get("pdtRemindAt"));
        assertEquals(at("2026-12-09T11:00"),fixture.row.get("pdtRemindSixAt"));
        assertEquals(at("2026-12-09T14:00"),fixture.row.get("pdtRemindNineAt"));
        assertEquals(at("2026-12-09T15:00"),fixture.row.get("pdtOverdueAt"));
        assertEquals(at("2026-12-09T12:00"),fixture.row.get("pdtUrgentAt"));
    }

    @ParameterizedTest
    @CsvSource({
        "2026-12-07T17:00, 2026-12-07T17:00",
        "2026-12-07T17:01, 2026-12-07T17:00",
        "2026-12-07T18:00, 2026-12-07T17:00"
    })
    void closingCapsTheReviewSlaForLateRoomUse(String use, String cutoff) {
        var fixture = new Fixture("2026-12-07T15:00");
        var started = at("2026-12-07T15:00");
        fixture.row.putAll(Map.of("id",REQUEST,"status","PENDING_REVIEW","startAt",at(use),"reviewStartedAt",started));

        fixture.service.ensureReviewDeadlines(REQUEST);

        verify(fixture.db).update(contains("pdt_remind_six_at"),eq(Timestamp.from(started)),
            eq(Timestamp.from(at("2026-12-08T08:00"))),eq(Timestamp.from(at("2026-12-08T11:00"))),
            eq(Timestamp.from(at("2026-12-08T14:00"))),eq(Timestamp.from(at(cutoff))),
            eq(Timestamp.from(started)),eq(REQUEST));
    }

    @Test
    void lateFirstDeliveryCannotRestoreAnOldHolidayDeadline() {
        var fixture = new Fixture("2026-12-04T16:00");
        fixture.pendingConfirmation("2026-12-07T07:00","2026-12-05T16:30",false);
        fixture.holidays("2026-12-05");
        var earlierEnd = Timestamp.from(at("2026-12-04T16:30"));

        fixture.service.recordFirstConfirmationDelivery(REQUEST,at("2026-12-04T16:00"));

        verify(fixture.db).update("update confirmation_tokens set expires_at=? where request_id=? and reminder=0",
            earlierEnd,REQUEST);
        verify(fixture.db).update("update email_outbox set expires_at=? where delivery_key=?",earlierEnd,"confirmation:1:0");
        assertFalse(fixture.service.confirmationDeliveryOpen(fixture.row,at("2026-12-04T16:30")));
    }

    private static BookingInput booking(String use, boolean accepted) {
        var start = local(use);
        return new BookingInput(null,null,5L,"Kiểm thử lịch làm việc",start,start.plusHours(1),10,"sla-fixture",
            BookingMode.SINGLE_DAY,new BookingInput.Representative("CLASS",null,null,null,null,null),accepted);
    }

    private static class Fixture {
        final JdbcTemplate db = mock(JdbcTemplate.class);
        final RepresentativeService representatives = mock(RepresentativeService.class);
        final Map<String,Object> row = new LinkedHashMap<>();
        final BookingService service;

        Fixture(String clockTime) {
            service = spy(new BookingService(db,mock(AuthService.class),representatives,Clock.fixed(at(clockTime),ZoneOffset.UTC),
                Duration.ofHours(8),"http://localhost:5173",true,false,MailConfiguration.Settings.OUTBOX));
            when(db.query("select * from booking_requests where id=? for update",Db.MAP,REQUEST)).thenReturn(List.of(row));
            when(db.query("select * from rooms where id=? for update",Db.MAP,5L)).thenReturn(List.of(Map.of("id",5L)));
            when(db.queryForObject("select nextval(pg_get_serial_sequence('booking_requests','id'))",Long.class)).thenReturn(REQUEST);
            when(representatives.resolve(eq(STUDENT),any())).thenReturn(
                new RepresentativeService.Snapshot(1L,20L,"CLASS","Lớp QA",null,null,null,null,null));
            doReturn(RESULT).when(service).detail(any(User.class),eq(REQUEST));
        }

        void holidays(String day) {
            when(db.queryForList("select holiday_date from business_holidays",Date.class)).thenReturn(List.of(Date.valueOf(day)));
        }

        void pendingConfirmation(String use, String cutoff, boolean delivered) {
            row.putAll(Map.of("id",REQUEST,"status","PENDING_CONFIRMATION","studentId",STUDENT.id(),
                "approverId",SIGNER.id(),"startAt",at(use),"confirmationSafeAt",at(cutoff),"confirmationExpiresAt",at(cutoff),
                "confirmationDuration","PT8H"));
            if (delivered) row.put("confirmationFirstDeliveredAt",at("2026-12-05T08:45"));
        }

        void token(String end) {
            when(db.query("select * from confirmation_tokens where request_id=? and token_hash=? for update",
                Db.MAP,REQUEST,AuthService.hash(TOKEN))).thenReturn(List.of(Map.of("id",2L,"expiresAt",at(end))));
        }
    }
}
