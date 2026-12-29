package vn.edu.uet.booking;

import jakarta.validation.Valid;
import java.time.LocalDate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/handovers")
public class HandoverController {
    private final HandoverService handovers;
    public HandoverController(HandoverService handovers) { this.handovers=handovers; }

    @GetMapping
    Object list(@AuthenticationPrincipal User user,@RequestParam(required=false) LocalDate date,
                @RequestParam(required=false) Long roomId,@RequestParam(required=false) Long requestId,
                @RequestParam(defaultValue="false") boolean usage,
                @RequestParam(required=false) String useStatus) {
        return handovers.list(user,date,roomId,requestId,usage,useStatus);
    }
    @GetMapping("/{id}")
    Object detail(@AuthenticationPrincipal User user,@PathVariable long id) { return handovers.detail(user,id); }

    @GetMapping("/{id}/replacement-rooms")
    Object replacements(@AuthenticationPrincipal User user,@PathVariable long id) { return handovers.candidates(user,id); }

    @PostMapping("/{id}/actions")
    Object action(@AuthenticationPrincipal User user,@PathVariable long id,@Valid @RequestBody HandoverService.Command input) {
        return handovers.mutate(user,id,input);
    }
}
