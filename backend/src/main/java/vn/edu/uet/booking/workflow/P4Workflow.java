package vn.edu.uet.booking.workflow;

import io.camunda.client.CamundaClient;
import io.camunda.client.api.command.ClientStatusException;
import io.camunda.client.api.response.ActivatedJob;
import io.camunda.client.api.worker.JobWorker;
import jakarta.annotation.PreDestroy;
import java.time.Duration;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.uet.booking.RoomReturnService;

@Component
@ConditionalOnProperty(name="app.workflow.enabled",havingValue="true",matchIfMissing=true)
public class P4Workflow {
    private enum Message {
        START("room-return-ready","start_published",
            "not w.start_published"),
        INSPECT("room-return-inspected","inspection_published",
            "w.process_key is not null and i.checked_at is not null and not w.inspection_published"),
        CONFIRM("room-return-confirmed","confirmation_published",
            "w.inspection_published and i.confirmed_at is not null and not w.confirmation_published");
        final String name,column,condition;
        Message(String name,String column,String condition) { this.name=name; this.column=column; this.condition=condition; }
    }

    private final CamundaClient client;
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final RoomReturnService returns;
    private final List<JobWorker> workers=new ArrayList<>();

    public P4Workflow(CamundaClient client,JdbcTemplate db,TransactionTemplate tx,RoomReturnService returns) {
        this.client=client; this.db=db; this.tx=tx; this.returns=returns;
    }

    @Scheduled(fixedDelay=1000,initialDelay=4200)
    void dispatch() {
        try {
            if (workers.isEmpty()) {
                client.newDeployResourceCommand().addResourceFromClasspath("bpmn/studenthub-p4.bpmn").send().join();
                for (String type:List.of("p4.bind","p4.inspect","p4.follow-up","p4.complete"))
                    workers.add(client.newWorker().jobType(type).handler((ignored,job)->handle(job))
                        .timeout(Duration.ofSeconds(45)).open());
            }
            db.update("""
                insert into room_return_workflows(session_id)
                select r.session_id from room_use_returns r join booking_sessions s on s.id=r.session_id
                join booking_requests b on b.id=s.request_id
                where r.workflow_ready_at is not null and b.illustration_key is null
                on conflict do nothing
                """);
            for (var message:Message.values())
                for (int i=0;i<15 && publish(message);i++) { /* bounded batch */ }
        } catch (RuntimeException failure) {
            LoggerFactory.getLogger(P4Workflow.class).warn("P4 dispatch will retry ({})",failure.getClass().getSimpleName());
        }
    }

    private boolean publish(Message message) {
        return Boolean.TRUE.equals(tx.execute(status->{
            var sessions=db.queryForList("""
                select w.session_id from room_return_workflows w
                left join room_return_inspections i on i.session_id=w.session_id
                where
                """+message.condition+" order by w.session_id limit 1 for update of w skip locked",Long.class);
            if (sessions.isEmpty()) return false;
            long id=sessions.getFirst();
            String key=Long.toString(id);
            try {
                client.newPublishMessageCommand().messageName(message.name).correlationKey(key)
                    .messageId("p4-"+message.name+"-"+key).timeToLive(Duration.ofDays(7))
                    .variables(message==Message.START ? Map.of("returnId",id,"returnKey",key) : Map.of())
                    .send().join();
            } catch (ClientStatusException failure) {
                if (!failure.getMessage().contains("ALREADY_EXISTS")) throw failure;
            }
            db.update("update room_return_workflows set "+message.column+"=true where session_id=?",id);
            return true;
        }));
    }

    private void handle(ActivatedJob job) {
        try {
            long id=((Number)job.getVariablesAsMap().get("returnId")).longValue();
            Map<String,Object> output=Map.of();
            switch (job.getType()) {
                case "p4.bind" -> {
                    int bound=db.update("""
                        update room_return_workflows set process_key=?
                        where session_id=? and (process_key is null or process_key=?)
                        """,job.getProcessInstanceKey(),id,job.getProcessInstanceKey());
                    if (bound!=1) {
                        client.newCancelInstanceCommand(job.getProcessInstanceKey()).send().join();
                        return;
                    }
                }
                case "p4.inspect" -> {
                    Boolean abnormal=db.queryForObject("""
                        select abnormality is not null from room_return_inspections where session_id=?
                        """,Boolean.class,id);
                    output=Map.of("returnAbnormal",Boolean.TRUE.equals(abnormal));
                }
                case "p4.follow-up" -> {
                    if (!Boolean.TRUE.equals(db.queryForObject("""
                        select follow_up is not null from room_return_inspections where session_id=?
                        """,Boolean.class,id))) throw new IllegalStateException("Missing abnormality follow-up");
                }
                case "p4.complete" -> returns.complete(id);
                default -> throw new IllegalArgumentException("Unknown P4 task");
            }
            client.newCompleteCommand(job.getKey()).variables(output).send().join();
        } catch (RuntimeException failure) {
            LoggerFactory.getLogger(P4Workflow.class).warn("P4 {} will retry ({})",job.getType(),failure.getClass().getSimpleName());
            client.newFailCommand(job.getKey()).retries(Math.max(0,job.getRetries()-1)).retryBackoff(Duration.ofSeconds(2))
                .errorMessage("P4 transaction or acknowledgement failed").send().join();
        }
    }

    @PreDestroy void stop() { workers.forEach(JobWorker::close); }
}
