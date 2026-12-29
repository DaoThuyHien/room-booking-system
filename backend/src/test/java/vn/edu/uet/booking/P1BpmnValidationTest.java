package vn.edu.uet.booking;

import static org.junit.jupiter.api.Assertions.*;

import io.camunda.zeebe.model.bpmn.Bpmn;
import io.camunda.zeebe.model.bpmn.instance.TimerEventDefinition;
import org.junit.jupiter.api.Test;

class P1BpmnValidationTest {
    @Test
    void modelPassesBpmnSchemaAndConfirmationTimerUsesAbsoluteDeadline() throws Exception {
        try (var stream = getClass().getResourceAsStream("/bpmn/studenthub-p1.bpmn")) {
            assertNotNull(stream);
            var model = Bpmn.readModelFromStream(stream);
            assertDoesNotThrow(() -> Bpmn.validateModel(model));
            assertNotNull(model.getModelElementById("ReviewYes"));
            assertNotNull(model.getModelElementById("ReviewNo"));
            var confirmationTimer = model.<io.camunda.zeebe.model.bpmn.instance.IntermediateCatchEvent>
                    getModelElementById("ConfirmationTimer");
            var timer = (TimerEventDefinition) confirmationTimer.getEventDefinitions().iterator().next();
            assertNotNull(timer.getTimeDate(), "Confirmation expiry must remain fixed across worker/network delays");
            assertEquals("=confirmationDeadline", timer.getTimeDate().getTextContent());
        }
    }
    @Test void workingSlaLoopsThroughAbsoluteCheckpoints() throws Exception {
        try(var stream=getClass().getResourceAsStream("/bpmn/pdt-sla.bpmn")) {
            var model=Bpmn.readModelFromStream(stream);Bpmn.validateModel(model);
            var timers=model.getModelElementsByType(TimerEventDefinition.class);
            assertEquals(1,timers.size());
            assertNotNull(model.getModelElementById("WaitCheck"));
            assertTrue(timers.stream().allMatch(t->t.getTimeDate()!=null));
            assertEquals(java.util.Set.of("=nextAt"),timers.stream().map(t->t.getTimeDate().getTextContent()).collect(java.util.stream.Collectors.toSet()));
        }
    }
}
