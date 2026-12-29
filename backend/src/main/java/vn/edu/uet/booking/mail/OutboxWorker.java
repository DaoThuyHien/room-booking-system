package vn.edu.uet.booking.mail;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.Map;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.stereotype.Component;
import vn.edu.uet.booking.AuthService;
import vn.edu.uet.booking.BookingService;
import vn.edu.uet.booking.Db;
import vn.edu.uet.booking.mail.MailConfiguration.Settings;

@Component
class OutboxWorker {
    private static final int MAX_ATTEMPTS = 3;
    private final JdbcTemplate db;
    private final Clock clock;
    private final BookingService bookings;
    private final Settings settings;
    private final SmtpTransport transport;
    private final boolean demo;
    private final String base;
    private final TransactionTemplate transactions;

    @EventListener(ApplicationReadyEvent.class)
    void blockObsoleteMail() {
        if (demo && settings.enabled() && !settings.configured())
            LoggerFactory.getLogger(OutboxWorker.class).warn("SMTP delivery blocked. Configure one StudentHub test mailbox and authenticated Gmail transport.");
        db.update("""
            update email_outbox e set status='BLOCKED',last_error='EVENT_ROLE_NOT_ALLOWED'
            from users u where e.recipient_user_id=u.id and
              ((u.role in ('ADVISOR','CLUB_MANAGER') and e.confirmation_token is null)
               or (u.role='STUDENT' and e.confirmation_token is not null))
              and e.status in ('DEMO_READY','FAILED','PENDING') and e.smtp_sent_at is null
            """);
        new NamedParameterJdbcTemplate(db).update("""
            update email_outbox e set status='BLOCKED',last_error='ROLE_SYSTEM_ONLY'
            from users u where e.recipient_user_id=u.id and u.role not in (:roles)
              and e.status in ('DEMO_READY','FAILED','PENDING') and e.smtp_sent_at is null
            """, Map.of("roles",MailPolicy.eligibleRoles()));
        db.update("""
            update email_outbox e set status='BLOCKED',last_error='CONFIRMATION_LINK_INACTIVE'
            where e.confirmation_token is not null and e.status in ('DEMO_READY','FAILED','PENDING')
              and e.smtp_sent_at is null and not exists (
                select from booking_requests b join confirmation_tokens t on t.request_id=b.id
                where b.id=e.request_id and b.approver_id=e.recipient_user_id and b.status='PENDING_CONFIRMATION'
                  and t.token_hash=encode(sha256(convert_to(e.confirmation_token,'UTF8')),'hex')
                  and not t.revoked and t.used_at is null and t.expires_at>?
                  and not exists(select from booking_approvals a where a.request_id=b.id and a.level=1))
            """,Timestamp.from(clock.instant()));
    }

    private String rejection(long id, String token) {
        if (!settings.configured()) return "SMTP_TEST_RECIPIENT_OR_TRANSPORT_NOT_CONFIGURED";
        var current = clock.instant();
        var permissions=db.query("""
            select b.start_at,b.confirmation_safe_at,b.confirmation_expires_at,u.active and e.smtp_requested and e.centralized_delivery and e.status='SENDING' as authorized,
                (?::text is null or (b.status='PENDING_CONFIRMATION' and b.approver_id=u.id
                     and not exists (select from booking_approvals a where a.request_id=b.id and a.level=1)
                     and exists (select from confirmation_tokens t where t.request_id=b.id and t.token_hash=?
                        and not t.revoked and t.used_at is null and t.expires_at>?))) valid_link
            from email_outbox e join users u on u.id=e.recipient_user_id
            join booking_requests b on b.id=e.request_id
            where e.id=?
            """,Db.MAP,token,token==null ? null : AuthService.hash(token),Timestamp.from(current),id);
        if (permissions.isEmpty() || !Boolean.TRUE.equals(permissions.getFirst().get("authorized")))
            return "LEGACY_OR_INACTIVE_MAIL";
        var request = permissions.getFirst();
        return Boolean.TRUE.equals(request.get("validLink")) && (token == null || bookings.confirmationDeliveryOpen(request,current))
            ? null : "CONFIRMATION_LINK_INACTIVE";
    }

    OutboxWorker(JdbcTemplate db, Clock clock, Settings settings, SmtpTransport transport, BookingService bookings,
                 TransactionTemplate transactions, @Value("${app.demo:true}") boolean demo, @Value("${app.public-url}") String base) {
        this.db = db;
        this.bookings = bookings;
        this.transactions = transactions;
        this.clock = clock;
        this.settings = settings;
        this.transport = transport;
        this.demo = demo;
        this.base = base;
    }

    @Scheduled(scheduler = "smtpScheduler", fixedDelay = 500, initialDelay = 2000)
    void dispatch() {
        if (!demo || !settings.enabled()) return;
        try {
            db.update("""
                update email_outbox set status='UNCERTAIN',last_error='SMTP_WORKER_INTERRUPTED'
                where smtp_requested and status='SENDING' and smtp_claimed_at < now()-interval '2 minutes'
                """);
            for (int i = 0; i < 10; i++) {
                // Commit the claim first. An interrupted SMTP handoff must not be retried blindly.
                var messages = db.query("""
                    with candidate as (
                        select id from email_outbox where smtp_requested and status='PENDING'
                            and smtp_next_attempt_at<=now() order by smtp_next_attempt_at,id
                        limit 1 for update skip locked
                    )
                    update email_outbox e set status='SENDING',smtp_claimed_at=now(),attempts=attempts+1
                    from candidate where e.id=candidate.id returning e.id,e.request_id,e.subject,
                        e.body,e.confirmation_token,e.attempts,e.delivery_key
                    """, Db.MAP);
                if (messages.isEmpty()) return;
                transactions.executeWithoutResult(tx -> deliver(messages.getFirst()));
            }
        } catch (RuntimeException failure) {
            // Connection failures and SQL exceptions may contain private values. Log a fixed message.
            LoggerFactory.getLogger(OutboxWorker.class).warn("SMTP outbox dispatch could not complete; claims will be reconciled.");
        }
    }

    private void deliver(Map<String,Object> message) {
        long id = Db.id(message,"id");
        String token = (String) message.get("confirmationToken");
        long requestId = Db.id(message,"requestId");
        String key = (String)message.get("deliveryKey");
        Long returnSession = key.startsWith("p3:return-reminder:")
            ? Long.parseLong(key.substring("p3:return-reminder:".length())) : null;
        // The return path locks the session before settling the booking and suppressing its reminder.
        if (returnSession != null) db.queryForList(
            "select session_id from room_use_sessions where session_id=? for share",Long.class,returnSession);
        boolean first = ("confirmation:"+requestId+":0").equals(key);
        db.queryForObject(first ? "select id from booking_requests where id=? for update" :
            "select id from booking_requests where id=? for share", Long.class,requestId);
        String role=db.queryForObject("""
            select u.role from users u join email_outbox e on u.id=e.recipient_user_id
            where e.id=? for share of u
            """,String.class,id);
        String reason = MailPolicy.allows(role, token != null) ? rejection(id,token)
            : MailPolicy.recipientLabel(role) == null ? "ROLE_SYSTEM_ONLY" : "EVENT_ROLE_NOT_ALLOWED";
        if (reason == null && returnSession != null && !returnReminderCurrent(returnSession))
            reason = "RETURN_WINDOW_CLOSED";
        if (reason != null) {
            finish(id,"BLOCKED",reason);
            return;
        }
        int attempts = ((Number) message.get("attempts")).intValue();
        String link = token == null ? null : MailConfiguration.confirmationLink(base, Db.id(message,"requestId"), token);
        var outcome = transport.send(id,settings.destination(),(String) message.get("subject"),(String) message.get("body"),link,
            () -> rejection(id,token) == null && (returnSession == null || returnReminderCurrent(returnSession)));
        switch (outcome) {
            case ACCEPTED -> {
                var delivered = clock.instant();
                db.update("""
                    update email_outbox set status='SENT',last_error=null,smtp_sent_at=?
                    where id=? and status='SENDING'
                    """,Timestamp.from(delivered),id);
                if (first) bookings.recordFirstConfirmationDelivery(requestId,delivered);
            }
            case REJECTED -> finish(id,"FAILED","SMTP_REJECTED");
            case UNCERTAIN -> finish(id,"UNCERTAIN","SMTP_ACCEPTANCE_UNKNOWN");
            case SKIPPED -> finish(id,"BLOCKED","SMTP_POLICY_CHANGED_BEFORE_SEND");
            case RETRYABLE -> {
                if (attempts >= MAX_ATTEMPTS) finish(id,"FAILED","SMTP_RETRIES_EXHAUSTED");
                else db.update("""
                    update email_outbox set status='PENDING',last_error='SMTP_TEMPORARY_FAILURE',
                       smtp_claimed_at=null,smtp_next_attempt_at=now()+make_interval(secs=>?)
                    where id=? and status='SENDING'
                    """, attempts == 1 ? 10 : 30,id);
            }
        }
    }

    private boolean returnReminderCurrent(long session) {
        var now = Timestamp.from(clock.instant());
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from room_use_sessions p join room_calendar c on c.id=p.calendar_id
                where p.session_id=? and p.status='IN_USE' and c.active and c.end_at<=?
                  and c.end_at+interval '15 minutes'>?
                  and not exists(select from room_use_returns r where r.session_id=p.session_id))
            """,Boolean.class,session,now,now));
    }

    private void finish(long id, String status, String error) {
        db.update("""
            update email_outbox set status=?,last_error=?,smtp_sent_at=null
            where id=? and status='SENDING'
            """, status,error,id);
    }
}
