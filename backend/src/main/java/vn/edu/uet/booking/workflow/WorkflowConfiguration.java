package vn.edu.uet.booking.workflow;

import io.camunda.client.CamundaClient;
import java.net.URI;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** The plain official Java client avoids tying the engine to a Spring SDK version. */
@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "app.workflow.enabled", havingValue = "true", matchIfMissing = true)
public class WorkflowConfiguration {
    @Bean(destroyMethod = "close")
    CamundaClient camundaClient(
            @Value("${app.workflow.grpc-address:http://localhost:26500}") String grpcAddress,
            @Value("${app.workflow.rest-address:http://localhost:8088}") String restAddress) {
        return CamundaClient.newClientBuilder()
                .applyEnvironmentVariableOverrides(false)
                .grpcAddress(URI.create(grpcAddress))
                .restAddress(URI.create(restAddress))
                .preferRestOverGrpc(false)
                .defaultRequestTimeout(Duration.ofSeconds(5))
                .numJobWorkerExecutionThreads(4)
                .defaultJobWorkerMaxJobsActive(8)
                .defaultJobWorkerStreamEnabled(false)
                .build();
    }
}
