package vn.edu.uet.booking.workflow;

import io.camunda.client.CamundaClient;
import io.camunda.client.api.response.ActivatedJob;
import io.camunda.client.api.worker.JobWorker;
import jakarta.annotation.PreDestroy;
import java.time.*;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.uet.booking.Db;
import vn.edu.uet.booking.HandoverService;

@Component
@ConditionalOnProperty(name="app.workflow.enabled",havingValue="true",matchIfMissing=true)
public class P2Workflow {
    private static final List<String> TASKS=List.of("p2.bind","p2.notify-handover-schedule","p2.record-handover",
        "p2.cancel-overdue-handover","p2.begin-use");
    private final CamundaClient client;
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final HandoverService service;
    private final Clock clock;
    private final List<JobWorker> workers=new ArrayList<>();

    public P2Workflow(CamundaClient client,JdbcTemplate db,TransactionTemplate tx,HandoverService service,Clock clock) {
        this.client=client;
        this.db=db;
        this.tx=tx;
        this.service=service;
        this.clock=clock;
    }

    @Scheduled(fixedDelay=1000,initialDelay=3500)
    void dispatch() {
        try {
            if (workers.isEmpty()) {
                client.newDeployResourceCommand().addResourceFromClasspath("bpmn/studenthub-p2.bpmn").send().join();
                for (String task:TASKS) workers.add(client.newWorker().jobType(task)
                    .handler((ignored,job)->handle(job)).timeout(Duration.ofSeconds(45)).open());
            }
            service.reconcile();
            for (int index=0;index<10 && publish(true);index++) { /* drain bounded batches */ }
            for (int index=0;index<10 && publish(false);index++) { /* drain bounded batches */ }
        } catch (RuntimeException e) {
            LoggerFactory.getLogger(P2Workflow.class).warn("P2 dispatch will retry ({})",e.getClass().getSimpleName());
        }
    }

    private boolean publish(boolean start) {
        return Boolean.TRUE.equals(tx.execute(transaction->{
            String predicate=start ? "not h.start_published and h.status in ('PENDING','INCIDENT','HANDED_OVER','IN_USE')" :
                "h.start_published and h.process_key is not null and h.ended_at is not null and not h.result_published";
            var rows=db.query("""
                select h.session_id,h.opens_at,h.deadline_at,h.process_key,s.start_at,
                   (h.status='WITHDRAWN' and exists(select from booking_session_cancellations x
                       where x.session_id=h.session_id and x.initiated_by_student)) student_withdrawn
                from booking_handovers h
                join booking_sessions s on s.id=h.session_id join booking_requests b on b.id=s.request_id where b.illustration_key is null and
                """+" "+predicate+" order by h.opens_at,h.session_id limit 1 for update of h skip locked",Db.MAP);
            if (rows.isEmpty()) return false;
            var row=rows.getFirst();
            long id=Db.id(row,"sessionId");
            String key=Long.toString(id);
            Map<String,Object> vars=start ? Map.of(
                "handoverId",id,"handoverKey",key,
                "handoverOpenAt",brokerTime(Db.time(row,"opensAt")),
                "handoverDeadlineAt",brokerTime(Db.time(row,"deadlineAt")),
                "sessionStartAt",brokerTime(Db.time(row,"startAt"))) : Map.of();
            // A stable broker deduplication ID plus durable process-key registration
            // protects retries even after the broker's deduplication TTL.
            try {
                if (!start && Boolean.TRUE.equals(row.get("studentWithdrawn"))) {
                    client.newCancelInstanceCommand(Db.id(row,"processKey")).send().join();
                } else client.newPublishMessageCommand().messageName(start?"P2_START":"P2_RESOLVED")
                    .correlationKey(key).messageId((start?"p2-start-":"p2-result-")+key)
                    .timeToLive(Duration.ofDays(7)).variables(vars).send().join();
            } catch (io.camunda.client.api.command.ClientStatusException e) {
                if (!e.getMessage().contains("ALREADY_EXISTS") &&
                    !(!start && Boolean.TRUE.equals(row.get("studentWithdrawn")) && e.getMessage().contains("NOT_FOUND"))) throw e;
            }
            db.update(start ? "update booking_handovers set start_published=true where session_id=?"
                            : "update booking_handovers set result_published=true where session_id=?",id);
            return true;
        }));
    }

    // In production clock and broker both use UTC. An isolated fixed offset
    // retains the same duration on the test broker without setting its clock.
    private String brokerTime(Instant businessTime) {
        return Instant.now().plus(Duration.between(clock.instant(),businessTime)).toString();
    }

    private void handle(ActivatedJob job) {
        try {
            long id=((Number)job.getVariablesAsMap().get("handoverId")).longValue();
            Map<String,Object> output=Map.of();
            switch (job.getType()) {
                case "p2.bind" -> {
                    if (!service.bind(id,job.getProcessInstanceKey())) {
                        client.newCancelInstanceCommand(job.getProcessInstanceKey()).send().join();
                        return;
                    }
                }
                case "p2.notify-handover-schedule" -> service.scheduleOpened(id);
                case "p2.record-handover" -> output=Map.of("handoverSuccessful",service.settle(id,false));
                case "p2.cancel-overdue-handover" -> output=Map.of("handoverSuccessful",service.settle(id,true));
                case "p2.begin-use" -> service.started(id);
                default -> throw new IllegalArgumentException("Unknown P2 task");
            }
            client.newCompleteCommand(job.getKey()).variables(output).send().join();
        } catch (RuntimeException e) {
            client.newFailCommand(job.getKey()).retries(Math.max(0,job.getRetries()-1))
                .retryBackoff(Duration.ofSeconds(2)).errorMessage("P2 transaction or Camunda acknowledgement failed")
                .send().join();
        }
    }

    @PreDestroy void stop() { workers.forEach(JobWorker::close); }
}
