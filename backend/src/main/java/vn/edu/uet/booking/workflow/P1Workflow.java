package vn.edu.uet.booking.workflow;

import io.camunda.client.CamundaClient;
import io.camunda.client.api.response.ActivatedJob;
import io.camunda.client.api.worker.JobWorker;
import jakarta.annotation.PreDestroy;
import java.time.Duration;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.uet.booking.BookingService;

/**
 * Camunda owns waits, decisions and timers. PostgreSQL stores authenticated human
 * decisions before reliable message delivery, plus idempotent service-task effects.
 */
@Component
@ConditionalOnProperty(name = "app.workflow.enabled", havingValue = "true", matchIfMissing = true)
public class P1Workflow {
    private static final Logger log = LoggerFactory.getLogger(P1Workflow.class);
    private static final Duration DEDUP_TTL = Duration.ofDays(7);
    private final CamundaClient client;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final BookingService bookings;
    private final String confirmationDuration;
    private final List<JobWorker> workers = new ArrayList<>();
    private final AtomicBoolean ready = new AtomicBoolean();
    private long lastDispatchFailureLog;

    public P1Workflow(CamundaClient client, JdbcTemplate jdbc, TransactionTemplate transaction,
                      BookingService bookings,
                      @Value("${app.confirmation-duration:PT8H}") String confirmationDuration) {
        this.client = client;
        this.jdbc = jdbc;
        this.transaction = transaction;
        this.bookings = bookings;
        if (Duration.parse(confirmationDuration).isNegative() || Duration.parse(confirmationDuration).isZero()
               ) {
            throw new IllegalArgumentException("Workflow timer durations must be positive ISO-8601 durations");
        }
        this.confirmationDuration = confirmationDuration;
    }

    @Scheduled(fixedDelayString = "${app.workflow.dispatch-interval-ms:500}", initialDelay = 1500)
    public void dispatch() {
        try {
            if (!ready.get()) initialize();
            // This insert is the durable start outbox. It can be recovered after any restart.
            jdbc.update("""
                    INSERT INTO workflow_starts(request_id)
                    SELECT id FROM booking_requests WHERE status = 'SUBMITTING'
                    ON CONFLICT (request_id) DO NOTHING
                    """);
            for (int i = 0; i < 20 && publishNextStart(); i++) { /* bounded batch */ }
            for (int i = 0; i < 30 && publishNextCommand(); i++) { /* bounded batch */ }
        } catch (Exception error) {
            // Do not report a request as completed when the broker is unavailable.
            long current = System.currentTimeMillis();
            if (current - lastDispatchFailureLog >= 15_000) {
                log.warn("P1 workflow dispatch will retry: {}", concise(error));
                lastDispatchFailureLog = current;
            }
        }
    }

    private void initialize() {
        client.newDeployResourceCommand().addResourceFromClasspath("bpmn/studenthub-p1.bpmn")
                .send().join();
        for (String type : List.of("p1-initialize", "p1-confirmation-timeout", "p1-mark-review",
                "p1-review-timeout", "p1-finalize", "p1-end")) {
            workers.add(client.newWorker().jobType(type)
                    .handler((jobClient, job) -> handle(job))
                    .name("studenthub-" + type).maxJobsActive(8)
                    .pollInterval(Duration.ofMillis(200)).timeout(Duration.ofSeconds(45))
                    .open());
        }
        ready.set(true);
        log.info("Executable StudentHub P1 BPMN deployed; six Camunda job workers registered");
    }

    private boolean publishNextStart() {
        return Boolean.TRUE.equals(transaction.execute(status -> {
            var rows = jdbc.queryForList("""
                    SELECT s.request_id, r.status, r.confirmation_duration FROM workflow_starts s
                    JOIN booking_requests r ON r.id=s.request_id
                    WHERE s.published_at IS NULL ORDER BY s.created_at, s.request_id
                    LIMIT 1 FOR UPDATE OF s SKIP LOCKED
                    """);
            if (rows.isEmpty()) return false;
            long requestId = ((Number) rows.getFirst().get("request_id")).longValue();
            if ("CANCELLED".equals(rows.getFirst().get("status"))) {
                jdbc.update("UPDATE workflow_starts SET published_at=CURRENT_TIMESTAMP WHERE request_id=?", requestId);
                return true;
            }
            try {
                client.newPublishMessageCommand().messageName("P1_START")
                        .correlationKey(Long.toString(requestId)).messageId("p1-start-" + requestId)
                        .timeToLive(DEDUP_TTL)
                        .variables(Map.of("requestId", requestId, "requestKey", Long.toString(requestId),
                                "reminderCount", 0, "confirmationTtl", rows.getFirst().get("confirmation_duration").toString()))
                        .send().join();
                jdbc.update("""
                        UPDATE workflow_starts SET published_at=CURRENT_TIMESTAMP,
                        attempts=attempts+1,last_error=NULL WHERE request_id=?
                        """, requestId);
                return true;
            } catch (Exception error) {
                if (alreadyPublished(error)) {
                    jdbc.update("UPDATE workflow_starts SET published_at=CURRENT_TIMESTAMP,last_error=NULL WHERE request_id=?", requestId);
                    return true;
                }
                jdbc.update("UPDATE workflow_starts SET attempts=attempts+1,last_error=? WHERE request_id=?", concise(error), requestId);
                return false;
            }
        }));
    }

    private boolean publishNextCommand() {
        return Boolean.TRUE.equals(transaction.execute(status -> {
            var rows = jdbc.queryForList("""
                    SELECT * FROM workflow_commands WHERE processed_at IS NULL
                    ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
                    """);
            if (rows.isEmpty()) return false;
            Map<String, Object> row = rows.getFirst();
            long commandId = ((Number) row.get("id")).longValue();
            long requestId = ((Number) row.get("request_id")).longValue();
            String type = row.get("command_type").toString();
            Map<String, Object> variables = new LinkedHashMap<>();
            if ("CONFIRM".equals(type)) variables.put("confirmationApproved", row.get("approved"));
            if ("REVIEW".equals(type)) variables.put("reviewApproved", row.get("approved"));
            try {
                client.newPublishMessageCommand().messageName("P1_" + type)
                        .correlationKey(Long.toString(requestId)).messageId("p1-command-" + commandId)
                        .timeToLive(DEDUP_TTL).variables(variables).send().join();
                jdbc.update("UPDATE workflow_commands SET processed_at=CURRENT_TIMESTAMP,attempts=attempts+1,last_error=NULL WHERE id=?", commandId);
                return true;
            } catch (Exception error) {
                if (alreadyPublished(error)) {
                    jdbc.update("UPDATE workflow_commands SET processed_at=CURRENT_TIMESTAMP,last_error=NULL WHERE id=?", commandId);
                    return true;
                }
                jdbc.update("UPDATE workflow_commands SET attempts=attempts+1,last_error=? WHERE id=?", concise(error), commandId);
                return false;
            }
        }));
    }

    private void handle(ActivatedJob job) {
        try {
            String result = transaction.execute(status -> executeBusinessEffect(job));
            if (result == null) {
                // A guarded duplicate instance can never produce another business transition.
                client.newCancelInstanceCommand(job.getProcessInstanceKey()).send().join();
            } else {
                client.newCompleteCommand(job.getKey()).variables(result).send().join();
            }
        } catch (Exception error) {
            log.error("P1 job {} ({}) failed, retry remains durable: {}", job.getKey(), job.getType(), concise(error));
            try {
                client.newFailCommand(job.getKey()).retries(Math.max(1, job.getRetries() - 1))
                        .retryBackoff(Duration.ofSeconds(5)).errorMessage(concise(error)).send().join();
            } catch (Exception ignored) {
                // A lost connection leaves the job available again when its activation lease expires.
            }
        }
    }

    private String executeBusinessEffect(ActivatedJob job) {
        // Same lock order as BookingService mutations: advisory guard, then row.
        jdbc.execute("SELECT pg_advisory_xact_lock(71001001)");
        long requestId = ((Number) job.getVariablesAsMap().get("requestId")).longValue();
        var requests = jdbc.queryForList("SELECT status,process_instance_key FROM booking_requests WHERE id=? FOR UPDATE", requestId);
        if (requests.isEmpty()) throw new IllegalStateException("Missing request for Camunda process");
        Map<String, Object> request = requests.getFirst();
        Object previousKey = request.get("process_instance_key");
        String thisKey = Long.toString(job.getProcessInstanceKey());
        if (previousKey != null && !thisKey.equals(previousKey.toString())) return null;
        jdbc.update("UPDATE booking_requests SET process_instance_key=? WHERE id=? AND process_instance_key IS NULL", thisKey, requestId);
        // Recover cancellation even after a buffered cancel message's retention expired.
        if (Set.of("CANCELLED", "EXPIRED", "REVIEW_EXPIRED").contains(request.get("status"))) return null;
        List<String> saved = jdbc.queryForList("SELECT result::text FROM workflow_job_effects WHERE job_key=?", String.class, job.getKey());
        if (!saved.isEmpty()) return saved.getFirst();

        Map<String, Object> output = new LinkedHashMap<>();
        if (!"CANCELLED".equals(request.get("status"))) {
            switch (job.getType()) {
                case "p1-initialize" -> {
                    bookings.workflowInitialConfirmation(requestId);
                    var checkpoint = bookings.workflowConfirmationCheckpoint(requestId);
                    output.put("confirmationDeadline", checkpoint == null ? confirmationDeadline(requestId) : checkpoint.toString());
                }
                case "p1-confirmation-timeout" -> confirmationTimeout(requestId, job, output);
                case "p1-mark-review" -> bookings.workflowMarkReview(requestId);
                case "p1-review-timeout" -> reviewTimeout(requestId, output);
                case "p1-finalize" -> output.put("outcome", bookings.workflowFinalize(requestId));
                case "p1-end" -> bookings.workflowEnd(requestId, job.getCustomHeaders().get("outcome"));
                default -> throw new IllegalArgumentException("Unsupported P1 job type");
            }
        }
        String json = client.getConfiguration().getJsonMapper().toJson(output);
        jdbc.update("INSERT INTO workflow_job_effects(job_key,request_id,result) VALUES (?,?,?::jsonb)", job.getKey(), requestId, json);
        return json;
    }

    private void confirmationTimeout(long requestId, ActivatedJob job, Map<String, Object> output) {
        var decisions = jdbc.queryForList("SELECT approved FROM booking_approvals WHERE request_id=? AND level=1", requestId);
        boolean received = !decisions.isEmpty();
        output.put("confirmationReceived", received);
        output.put("confirmationExpired", false);
        if (received) {
            // A token used before its expiry wins even if delivery raced the timer.
            output.put("confirmationApproved", decisions.getFirst().get("approved"));
            return;
        }
        var checkpoint = bookings.workflowConfirmationCheckpoint(requestId);
        if (checkpoint != null) {
            boolean expired = "EXPIRED".equals(jdbc.queryForObject(
                "select status from booking_requests where id=?", String.class,requestId));
            output.put("confirmationExpired",expired);
            output.put("confirmationDeadline",checkpoint.toString());
            return;
        }
        int reminders = ((Number) job.getVariablesAsMap().getOrDefault("reminderCount", 0)).intValue();
        if (reminders < 2) {
            bookings.workflowRotateConfirmation(requestId, reminders + 1);
            output.put("reminderCount", reminders + 1);
            output.put("confirmationDeadline", confirmationDeadline(requestId));
        } else {
            bookings.workflowExpireConfirmation(requestId);
            output.put("confirmationExpired", true);
        }
    }

    private String confirmationDeadline(long requestId) {
        return jdbc.queryForObject("SELECT expires_at FROM confirmation_tokens WHERE request_id=? ORDER BY reminder DESC LIMIT 1",
                Timestamp.class, requestId).toInstant().toString();
    }

    private void reviewTimeout(long requestId, Map<String, Object> output) {
        var decisions = jdbc.queryForList("SELECT approved FROM workflow_commands WHERE request_id=? AND command_type='REVIEW'", requestId);
        boolean received = !decisions.isEmpty();
        output.put("reviewReceived", received);
        if (received) output.put("reviewApproved", decisions.getFirst().get("approved"));
        else bookings.workflowPdtReminder(requestId);
    }

    public boolean isReady() { return ready.get(); }

    private static boolean alreadyPublished(Exception error) {
        return concise(error).contains("ALREADY_EXISTS");
    }

    private static String concise(Throwable error) {
        Throwable cause = error;
        while (cause.getCause() != null) cause = cause.getCause();
        String message = cause.getClass().getSimpleName() + ": " + cause.getMessage();
        return message.length() > 1000 ? message.substring(0, 1000) : message;
    }

    @PreDestroy
    void closeWorkers() { workers.forEach(JobWorker::close); }
}
