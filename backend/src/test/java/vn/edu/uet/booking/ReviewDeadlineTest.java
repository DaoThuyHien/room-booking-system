package vn.edu.uet.booking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import vn.edu.uet.booking.mail.MailConfiguration;

class ReviewDeadlineTest {
    @Test
    void apiRejectsAtExactDeadlineWhileUnderlyingRowStillWaitsForReview() {
        long id = 1L;
        Instant deadline = Instant.parse("2026-12-01T03:00:00Z");
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query("select * from booking_requests where id=? for update", Db.MAP, id))
            .thenReturn(List.of(Map.of("id", id, "status", "PENDING_REVIEW",
                "pdtUrgentAt", deadline.minus(Duration.ofHours(3)), "pdtOverdueAt", deadline, "pdtRemindAt", deadline.minus(Duration.ofHours(3)))));
        when(db.queryForObject("select exists(select 1 from booking_approvals where request_id=? and level=? and approved)",
            Boolean.class, id, 1)).thenReturn(true);
        BookingService service = new BookingService(db, mock(AuthService.class), new RepresentativeService(db),
            Clock.fixed(deadline, ZoneOffset.UTC), Duration.ofHours(8), "http://localhost:5173", true, false,
            MailConfiguration.Settings.OUTBOX);

        var error = assertThrows(ApiException.class,
            () -> service.review(new User(2, "", "", "", "PDT"), id, true, ""));
        assertEquals(409, error.status());
        assertEquals("Yêu cầu đã quá hạn xét duyệt.", error.getMessage());
    }
}
