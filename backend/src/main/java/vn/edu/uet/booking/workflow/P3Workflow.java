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
import vn.edu.uet.booking.Db;
import vn.edu.uet.booking.RoomUseService;

@Component
@ConditionalOnProperty(name="app.workflow.enabled",havingValue="true",matchIfMissing=true)
public class P3Workflow {
    private final CamundaClient client;
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final List<JobWorker> workers = new ArrayList<>();

    public P3Workflow(CamundaClient client, JdbcTemplate db, TransactionTemplate tx) {
        this.client=client;
        this.db=db;
        this.tx=tx;
    }

    @Scheduled(fixedDelay=1000,initialDelay=3800)
    void dispatch() {
        try {
            if (workers.isEmpty()) {
                client.newDeployResourceCommand().addResourceFromClasspath("bpmn/studenthub-p3.bpmn").send().join();
                for (String type : List.of("p3.bind","p3.extension","p3.incident","p3.prepare-return","p3.close-day"))
                    workers.add(client.newWorker().jobType(type).handler((ignored,job)->handle(job))
                        .timeout(Duration.ofSeconds(45)).open());
            }
            for (int i=0; i<10 && publishStart(); i++) { /* drain starts */ }
            for (int i=0; i<20 && publishEvent(); i++) { /* drain events */ }
        } catch (RuntimeException failure) {
            LoggerFactory.getLogger(P3Workflow.class).warn("P3 dispatch will retry ({})",failure.getClass().getSimpleName());
        }
    }

    private boolean publishStart() {
        return Boolean.TRUE.equals(tx.execute(status -> {
            var pending=db.queryForList("""
                select p.session_id from room_use_sessions p join booking_sessions s on s.id=p.session_id
                join booking_requests b on b.id=s.request_id
                where b.illustration_key is null and p.process_key is null
                  and (start_published_at is null or start_published_at<now()-interval '1 minute')
                order by p.started_at limit 1 for update of p skip locked
                """,Long.class);
            if (pending.isEmpty()) return false;
            long id=pending.getFirst();
            String key=Long.toString(id);
            publish("P3_START",key,"p3-start-"+key,Map.of("useId",id,"useKey",key));
            db.update("update room_use_sessions set start_published_at=now() where session_id=?",id);
            return true;
        }));
    }

    private boolean publishEvent() {
        return Boolean.TRUE.equals(tx.execute(status -> {
            var pending=db.query("""
                select e.id,e.session_id,e.message_name from room_use_events e
                join room_use_sessions p on p.session_id=e.session_id
                where p.process_key is not null and e.handled_at is null
                  and (e.published_at is null or e.published_at<now()-interval '1 minute')
                  and not exists(select from room_use_events earlier
                     where earlier.session_id=e.session_id and earlier.id<e.id and earlier.handled_at is null)
                order by e.id limit 1 for update of e skip locked
                """,Db.MAP);
            if (pending.isEmpty()) return false;
            var event=pending.getFirst();
            long id=Db.id(event,"id");
            String message=(String) event.get("messageName");
            String variable=switch (message) {
                case RoomUseService.EXTENSION -> "extensionEventId";
                case RoomUseService.INCIDENT -> "incidentEventId";
                case RoomUseService.RETURN -> "returnEventId";
                case RoomUseService.DAY_CLOSED -> "dayCloseEventId";
                default -> throw new IllegalStateException("Unknown P3 event");
            };
            publish(message,event.get("sessionId").toString(),"p3-event-"+id,Map.of(variable,id));
            db.update("update room_use_events set published_at=now() where id=?",id);
            return true;
        }));
    }

    private void publish(String name,String key,String id,Map<String,Object> variables) {
        try {
            client.newPublishMessageCommand().messageName(name).correlationKey(key).messageId(id)
                .timeToLive(Duration.ofDays(7)).variables(variables).send().join();
        } catch (ClientStatusException failure) {
            if (!failure.getMessage().contains("ALREADY_EXISTS")) throw failure;
        }
    }

    private void handle(ActivatedJob job) {
        try {
            var input=job.getVariablesAsMap();
            long session=((Number)input.get("useId")).longValue();
            if ("p3.bind".equals(job.getType())) {
                int bound=db.update("""
                    update room_use_sessions set process_key=? where session_id=?
                      and (process_key is null or process_key=?)
                    """,job.getProcessInstanceKey(),session,job.getProcessInstanceKey());
                if (bound==0) {
                    client.newCancelInstanceCommand(job.getProcessInstanceKey()).send().join();
                    return;
                }
                client.newCompleteCommand(job.getKey()).send().join();
                return;
            }
            var output=switch (job.getType()) {
                case "p3.extension" -> event(input,"extensionEventId",RoomUseService.EXTENSION,session,false);
                case "p3.incident" -> event(input,"incidentEventId",RoomUseService.INCIDENT,session,false);
                case "p3.prepare-return" -> event(input,"returnEventId",RoomUseService.RETURN,session,true);
                case "p3.close-day" -> event(input,"dayCloseEventId",RoomUseService.DAY_CLOSED,session,false);
                default -> throw new IllegalStateException("Unknown P3 task");
            };
            client.newCompleteCommand(job.getKey()).variables(output).send().join();
        } catch (RuntimeException failure) {
            LoggerFactory.getLogger(P3Workflow.class).warn("P3 {} will retry ({})",job.getType(),failure.getClass().getSimpleName());
            client.newFailCommand(job.getKey()).retries(Math.max(0,job.getRetries()-1)).retryBackoff(Duration.ofSeconds(2))
                .errorMessage("P3 event could not be acknowledged").send().join();
        }
    }

    private Map<String,Object> event(Map<String,Object> input,String variable,String message,long session,boolean returning) {
        long id=((Number)input.get(variable)).longValue();
        return tx.execute(status -> {
            String outcome=db.queryForObject("""
                update room_use_events set handled_at=coalesce(handled_at,now())
                where id=? and session_id=? and message_name=? returning outcome
                """,String.class,id,session,message);
            if (returning && db.update("""
                update room_use_returns set workflow_ready_at=coalesce(workflow_ready_at,now())
                where session_id=?
                """,session)!=1) throw new IllegalStateException("Missing P4 intake");
            return Map.of("p3Outcome",Objects.requireNonNull(outcome));
        });
    }

    @PreDestroy void stop() { workers.forEach(JobWorker::close); }
}
