package vn.edu.uet.booking.workflow;

import io.camunda.client.CamundaClient;
import io.camunda.client.api.response.ActivatedJob;
import io.camunda.client.api.worker.JobWorker;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Component;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.slf4j.LoggerFactory;
import vn.edu.uet.booking.BookingService;

/** Separate durable SLA process also covers instances running an older P1 model. */
@Component
@ConditionalOnProperty(name="app.workflow.enabled",havingValue="true",matchIfMissing=true)
public class PdtSlaWorkflow {
    private final CamundaClient client;private final JdbcTemplate db;private final TransactionTemplate tx;private final BookingService bookings;
    private JobWorker worker;
    public PdtSlaWorkflow(CamundaClient client,JdbcTemplate db,TransactionTemplate tx,BookingService bookings){this.client=client;this.db=db;this.tx=tx;this.bookings=bookings;}
    @Scheduled(fixedDelay=1000,initialDelay=3000)
    public void dispatch(){try {
        if(worker==null){client.newDeployResourceCommand().addResourceFromClasspath("bpmn/pdt-sla.bpmn").send().join();worker=client.newWorker().jobType("pdt-sla").handler((c,j)->handle(j)).timeout(Duration.ofSeconds(30)).open();}
        for(Long id:db.queryForList("select id from booking_requests where status='PENDING_REVIEW' and pdt_remind_at is null",Long.class)) bookings.ensureReviewDeadlines(id);
        db.update("insert into pdt_sla_dispatch(request_id) select id from booking_requests where status='PENDING_REVIEW' on conflict do nothing");
        for(var r:db.queryForList("select d.request_id from pdt_sla_dispatch d join booking_requests b on b.id=d.request_id where not d.published and b.status='PENDING_REVIEW'")){
            long id=((Number)r.get("request_id")).longValue();
            try{client.newPublishMessageCommand().messageName("PDT_SLA_START").correlationKey("sla-"+id).messageId("pdt-sla-"+id).timeToLive(Duration.ofDays(7))
              .variables(Map.of("requestId",id)).send().join();}
            catch(Exception e){if(!e.toString().contains("ALREADY_EXISTS"))throw e;}
            db.update("update pdt_sla_dispatch set published=true where request_id=?",id);
        }
        for(var r:db.queryForList("select d.request_id,d.process_key from pdt_sla_dispatch d join booking_requests b on b.id=d.request_id where d.process_key is not null and (b.status<>'PENDING_REVIEW' or exists(select 1 from booking_approvals a where a.request_id=b.id and a.level=2))")){
            try{client.newCancelInstanceCommand(((Number)r.get("process_key")).longValue()).send().join();}catch(Exception e){if(!e.toString().contains("NOT_FOUND"))throw e;}
            db.update("update pdt_sla_dispatch set process_key=null where request_id=?",r.get("request_id"));
        }
    }catch(Exception e){LoggerFactory.getLogger(getClass()).warn("PDT SLA dispatch retries: {}",e.getMessage());}}
    private void handle(ActivatedJob job){try{
        Instant next=tx.execute(s->{
            db.execute("select pg_advisory_xact_lock(71001001)");
            long id=((Number)job.getVariablesAsMap().get("requestId")).longValue();
            var r=db.queryForMap("select b.status,d.process_key from booking_requests b join pdt_sla_dispatch d on d.request_id=b.id where b.id=? for update",id);
            if(!"PENDING_REVIEW".equals(r.get("status")))return null;
            if(r.get("process_key")!=null && ((Number)r.get("process_key")).longValue()!=job.getProcessInstanceKey())return null;
            db.update("update pdt_sla_dispatch set process_key=? where request_id=?",job.getProcessInstanceKey(),id);
            return bookings.workflowPdtReminder(id);
        });
        if(next==null)client.newCancelInstanceCommand(job.getProcessInstanceKey()).send().join();
        else client.newCompleteCommand(job.getKey()).variables(Map.of("nextAt",next.toString())).send().join();
    }catch(Exception e){client.newFailCommand(job.getKey()).retries(3).retryBackoff(Duration.ofSeconds(3)).errorMessage("Retry durable PDT SLA callback").send();}}
    @PreDestroy void close(){if(worker!=null)worker.close();}
}
