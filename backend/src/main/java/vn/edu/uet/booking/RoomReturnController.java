package vn.edu.uet.booking;

import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/returns")
public class RoomReturnController {
    private final RoomReturnService returns;

    public RoomReturnController(RoomReturnService returns) { this.returns=returns; }

    @GetMapping
    Object list(@AuthenticationPrincipal User user, @RequestParam(required=false) Long handoverId,
                @RequestParam(required=false) Boolean completed) {
        return returns.list(user,handoverId,completed);
    }

    @GetMapping("/{id}")
    Object detail(@AuthenticationPrincipal User user, @PathVariable long id) {
        return returns.detail(user,id);
    }

    @GetMapping("/{id}/photos/{position}")
    ResponseEntity<byte[]> photo(@AuthenticationPrincipal User user, @PathVariable long id, @PathVariable int position) {
        var photo=returns.photo(user,id,position);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .contentType(MediaType.parseMediaType(photo.mediaType()))
            .header("X-Content-Type-Options","nosniff").body(photo.bytes());
    }

    @PostMapping("/{id}/actions")
    Object act(@AuthenticationPrincipal User user, @PathVariable long id,
               @RequestBody @Valid RoomReturnService.Command command) {
        return returns.act(user,id,command);
    }
}
