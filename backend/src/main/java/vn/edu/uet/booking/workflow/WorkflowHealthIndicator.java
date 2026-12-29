package vn.edu.uet.booking.workflow;

import io.camunda.client.CamundaClient;
import java.time.Duration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

/** Health must not claim UP while BPMN failed to deploy or the broker is unavailable. */
@Component("workflow")
@ConditionalOnProperty(name = "app.workflow.enabled", havingValue = "true", matchIfMissing = true)
public class WorkflowHealthIndicator implements HealthIndicator {
    private final P1Workflow workflow;
    private final CamundaClient client;

    public WorkflowHealthIndicator(P1Workflow workflow, CamundaClient client) {
        this.workflow = workflow;
        this.client = client;
    }

    @Override
    public Health health() {
        if (!workflow.isReady()) return Health.down().withDetail("modelDeployed", false).build();
        try {
            boolean available = !client.newTopologyRequest().requestTimeout(Duration.ofSeconds(2))
                    .send().join().getBrokers().isEmpty();
            return available ? Health.up().build() : Health.down().build();
        } catch (Exception error) {
            return Health.down().withDetail("brokerAvailable", false).build();
        }
    }
}
