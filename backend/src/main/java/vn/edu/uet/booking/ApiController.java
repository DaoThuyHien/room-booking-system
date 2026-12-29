package vn.edu.uet.booking;

import java.time.*;
import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class ApiController {
    private final BookingService bookings;private final AuthService auth;
    public ApiController(BookingService bookings,AuthService auth) { this.bookings=bookings;this.auth=auth; }
    public record Login(@NotBlank @Email @Size(max=150) String email,@NotBlank @Size(max=200) String password,
        @Pattern(regexp="STUDENT|ADVISOR|CLUB_MANAGER|PDT|LECTURE_STAFF") String role) {}
    public record Decision(String token,Boolean approved,@Size(max=2000) String reason,Boolean scheduleConflict) {}
    public record Cancellation(UUID operationId) {}
    public record TimetableResolution(@NotNull Long roomId,@NotNull OffsetDateTime startAt,@NotNull OffsetDateTime endAt,@NotBlank @Size(max=2000) String reason) {}
    public record Timetable(@NotBlank @Size(max=100) String externalKey,@NotNull Long roomId,@NotBlank @Size(max=200) String title,@NotNull OffsetDateTime startAt,@NotNull OffsetDateTime endAt) {}
    @PostMapping("/auth/login")
    public ResponseEntity<Map<String,Object>> login(@Valid @RequestBody Login input) {
        var session = auth.login(input.email(), input.password(), input.role());
        return ResponseEntity.ok()
            .header(AuthService.SESSION_REMAINING_HEADER, Long.toString(auth.remainingMillis(session.expiresAt())))
            .body(Map.of("token", session.token(), "user", session.user()));
    }
    @GetMapping("/auth/me") public User me(@AuthenticationPrincipal User user) { return user; }
    @PostMapping("/auth/logout") public ResponseEntity<Void> logout(@RequestHeader("Authorization") String authorization) { auth.logout(authorization.substring(7));return ResponseEntity.noContent().build(); }
    @GetMapping("/time-policy") public Map<String,Object> timePolicy() { return bookings.timePolicy(); }
    @GetMapping("/organizations") public List<Map<String,Object>> organizations(@AuthenticationPrincipal User user) { return bookings.organizations(user); }
    @GetMapping("/rooms") public List<Map<String,Object>> rooms(@AuthenticationPrincipal User user,@RequestParam(required=false) OffsetDateTime startAt,@RequestParam(required=false) OffsetDateTime endAt,@RequestParam(defaultValue="1") int attendees,@RequestParam(required=false) Long revisionOfId,@RequestParam(defaultValue="SINGLE_DAY") BookingMode bookingMode,
        @RequestParam(defaultValue="false") boolean recommend,@RequestParam(defaultValue="CLASS") String representativeType) {
        return bookings.rooms(user,startAt==null?null:startAt.toInstant(),endAt==null?null:endAt.toInstant(),
            attendees,revisionOfId,bookingMode,recommend,representativeType);
    }
    @GetMapping("/requests") public List<Map<String,Object>> requests(@AuthenticationPrincipal User user) { return bookings.list(user); }
    @GetMapping("/requests/{id}")
    public Map<String,Object> request(@AuthenticationPrincipal User user, @PathVariable long id,
            @RequestHeader(value="X-Confirmation-Token", required=false) String token) {
        return bookings.detailForLink(user, id, token);
    }
    @PostMapping("/requests") public ResponseEntity<Map<String,Object>> create(@AuthenticationPrincipal User user,@Valid @RequestBody BookingInput input) { return ResponseEntity.status(201).body(bookings.submit(user,input)); }
    @PatchMapping("/requests/{id}") public ResponseEntity<Map<String,Object>> revise(
        @AuthenticationPrincipal User user,@PathVariable long id,@RequestParam(defaultValue="false") boolean reapply,
        @Valid @RequestBody BookingInput input) {
        return ResponseEntity.status(201).body(reapply?bookings.reapply(user,id,input):bookings.revise(user,id,input));
    }
    @PostMapping("/requests/{id}/confirm") public ResponseEntity<Map<String,Object>> confirm(@AuthenticationPrincipal User user,@PathVariable long id,@Valid @RequestBody Decision input) { if(input.approved()==null) throw ApiException.bad("DECISION_REQUIRED","Vui lòng chọn xác nhận hoặc từ chối.");return ResponseEntity.accepted().body(bookings.confirm(user,id,input.token(),input.approved(),input.reason())); }
    @PostMapping("/requests/{id}/review") public ResponseEntity<Map<String,Object>> review(@AuthenticationPrincipal User user,@PathVariable long id,@Valid @RequestBody Decision input) { if(input.approved()==null) throw ApiException.bad("DECISION_REQUIRED","Vui lòng chọn phê duyệt hoặc từ chối.");return ResponseEntity.accepted().body(bookings.review(user,id,input.approved(),input.reason(),Boolean.TRUE.equals(input.scheduleConflict()))); }
    public record ScheduleCancellation(@Positive Long sessionId,@NotNull UUID operationId,
        @NotBlank @Size(max=2000) String reason) {}
    @PostMapping("/requests/{id}/cancel-schedule")
    public Map<String,Object> cancelSchedule(@AuthenticationPrincipal User user,@PathVariable long id,
        @Valid @RequestBody ScheduleCancellation input) {
        return bookings.cancelScheduledSessions(user,id,input.sessionId(),input.operationId(),input.reason());
    }
    @GetMapping("/requests/{id}/confirmation-recipient")
    public ResponseEntity<Void> confirmationRecipient(@AuthenticationPrincipal User user,@PathVariable long id) {
        bookings.requireConfirmationRecipient(user,id);
        return ResponseEntity.noContent().build();
    }
    @PostMapping("/requests/{id}/cancel") public Map<String,Object> cancel(@AuthenticationPrincipal User user,@PathVariable long id,@Valid @RequestBody(required=false) Cancellation input) { return bookings.cancel(user,id,input==null?null:input.operationId()); }
    @GetMapping("/outbox") public List<Map<String,Object>> outbox(@AuthenticationPrincipal User user) { return bookings.outbox(user); }
    @PostMapping("/outbox/{id}/retry") public Map<String,Object> retry(@AuthenticationPrincipal User user,@PathVariable long id) { return bookings.retryEmail(user,id); }
    @PostMapping("/outbox/{id}/simulate-failure") public ResponseEntity<Void> failure(@AuthenticationPrincipal User user,@PathVariable long id) { bookings.simulateEmailFailure(user,id);return ResponseEntity.noContent().build(); }
    @GetMapping("/notifications") public List<Map<String,Object>> notifications(@AuthenticationPrincipal User user) { return bookings.notifications(user); }
    @PostMapping("/notifications/{id}/read") public ResponseEntity<Void> read(@AuthenticationPrincipal User user,@PathVariable long id) { bookings.readNotification(user,id);return ResponseEntity.noContent().build(); }
    @GetMapping("/rooms/{roomId}/weekly-timetable") public List<Map<String,Object>> weeklyTimetable(@PathVariable long roomId) { return bookings.weeklyTimetable(roomId); }
    @GetMapping("/calendar") public List<Map<String,Object>> calendar(@AuthenticationPrincipal User user,
        @RequestParam(required=false) Long roomId, @RequestParam(required=false) LocalDate date) {
        return date == null ? bookings.calendar(roomId) : bookings.calendarDay(user,date,roomId);
    }
    @GetMapping("/timetable-conflicts") public List<Map<String,Object>> conflicts(@AuthenticationPrincipal User user) { return bookings.timetableConflicts(user); }
    @PostMapping("/timetable-conflicts/{id}/resolve") public Map<String,Object> resolve(@AuthenticationPrincipal User user,@PathVariable long id,@Valid @RequestBody TimetableResolution input) { return bookings.resolveTimetable(user,id,input.roomId(),input.startAt().toInstant(),input.endAt().toInstant(),input.reason()); }
    @PostMapping("/timetable-sync") public Map<String,Object> sync(@AuthenticationPrincipal User user,@Valid @RequestBody Timetable input) { return bookings.syncTimetable(user,input.externalKey(),input.roomId(),input.title(),input.startAt().toInstant(),input.endAt().toInstant()); }
}
