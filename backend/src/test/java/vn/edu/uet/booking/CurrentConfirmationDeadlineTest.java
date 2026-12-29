package vn.edu.uet.booking;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

/** Regression for a restart that changes test timers while a real 8-hour request is still pending. */
class CurrentConfirmationDeadlineTest {
    private static final Instant ISSUED=Instant.parse("2026-11-20T01:00:00Z");
    @Test void queuedRequestUsesItsPersistedPeriodRatherThanNewRuntimeConfiguration() {
        Harness h=new Harness("SUBMITTING",ISSUED);
        h.service.workflowInitialConfirmation(1);
        assertEquals(1,h.tokens.size());
        assertEquals(ISSUED,((Timestamp)h.tokens.getFirst()[3]).toInstant());
        assertEquals(ISSUED.plus(Duration.ofHours(8)),((Timestamp)h.tokens.getFirst()[2]).toInstant());
    }
    @Test void restartOrWorkerOutageCannotStretchOrShortenTheThreeAbsoluteWindows() {
        Harness h=new Harness("PENDING_CONFIRMATION",ISSUED.plus(Duration.ofHours(20)));
        h.service.workflowRotateConfirmation(1,1);
        h.service.workflowRotateConfirmation(1,2);
        assertEquals(ISSUED.plus(Duration.ofHours(16)),((Timestamp)h.tokens.get(0)[2]).toInstant());
        assertEquals(ISSUED.plus(Duration.ofHours(24)),((Timestamp)h.tokens.get(1)[2]).toInstant());
        assertEquals(1,h.notifications,"Only the still-valid reminder window may notify the signer");
        assertTrue(((Timestamp)h.tokens.get(0)[2]).toInstant().isBefore(h.clock.instant()),"An overdue reminder must catch up instead of granting a fresh 8-hour window");
    }
    @Test void recordedDecisionSurvivesCallbacksWhileAwaitingCamunda() {
        Harness h=new Harness("PENDING_CONFIRMATION",ISSUED.plus(Duration.ofHours(24)),true);
        h.service.workflowInitialConfirmation(1);
        h.service.workflowRotateConfirmation(1,2);
        h.service.workflowExpireConfirmation(1);
        assertTrue(h.tokens.isEmpty());
        assertEquals(0,h.updates);
    }
    private static class Harness {
        int notifications;
        int updates;
        final List<Object[]> tokens=new ArrayList<>();
        final Clock clock;
        final BookingService service;
        Harness(String state,Instant now) {
            this(state,now,false);
        }
        Harness(String state,Instant now,boolean hasDecision) {
            clock=Clock.fixed(now,ZoneOffset.UTC);
            Map<String,Object> request=new LinkedHashMap<>(Map.of("id",1L,"status",state,"confirmationDuration","PT8H","code","P1-000001","purpose","Sinh hoạt lớp mẫu","studentId",1L,"approverId",2L));
            JdbcTemplate db=mock(JdbcTemplate.class,invocation->{
                String method=invocation.getMethod().getName();
                Object[] args=invocation.getRawArguments();
                String sql=args.length>0 && args[0] instanceof String text?text:"";
                if(method.equals("query")) {
                    if(sql.startsWith("select * from booking_requests")) return List.of(request);
                    if(sql.startsWith("select issued_at,expires_at")) return List.of(Map.of("issuedAt",ISSUED,"expiresAt",ISSUED.plus(Duration.ofHours(8))));
                    return List.of();
                }
                if(method.equals("queryForObject")) {
                    if(args.length>1 && args[1]==Boolean.class) return hasDecision && sql.contains("from booking_approvals");
                    if(args.length>1 && args[1]==String.class) return "cvht.demo@vnu.edu.vn";
                }
                if(method.equals("update")) {
                    updates++;
                    if(sql.startsWith("insert into notifications")) notifications++;
                    if(sql.startsWith("insert into confirmation_tokens")) tokens.add(((Object[])args[1]).clone());
                    return 1;
                }
                return null;
            });
            AuthService auth=mock(AuthService.class);when(auth.randomToken()).thenReturn("synthetic-regression-token");
            // The runtime has changed to a 10-second test policy after this request was submitted.
            service=new BookingService(db,auth,new RepresentativeService(db),clock,Duration.ofSeconds(10),"http://localhost:5173",true,false,vn.edu.uet.booking.mail.MailConfiguration.Settings.OUTBOX);
        }
    }
}
