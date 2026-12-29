package vn.edu.uet.booking;

import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/handovers/{handoverId}/use")
public class RoomUseController {
    private final RoomUseService service;

    public RoomUseController(RoomUseService service) {
        this.service = service;
    }

    @GetMapping
    Object list(@AuthenticationPrincipal User user, @PathVariable long handoverId) {
        return service.list(user, handoverId);
    }

    @GetMapping("/{sessionId}/replacement-rooms")
    Object replacements(@AuthenticationPrincipal User user, @PathVariable long handoverId,
                        @PathVariable long sessionId, @RequestParam long incidentId) {
        return service.replacements(user, handoverId, sessionId, incidentId);
    }

    @PostMapping("/{sessionId}/actions")
    Object action(@AuthenticationPrincipal User user, @PathVariable long handoverId,
                  @PathVariable long sessionId, @Valid @RequestBody RoomUseService.Command input) {
        return service.act(user, handoverId, sessionId, input);
    }
}
