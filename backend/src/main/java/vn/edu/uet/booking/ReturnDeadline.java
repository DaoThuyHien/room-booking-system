package vn.edu.uet.booking;

import java.time.Duration;
import java.time.Instant;

record ReturnDeadline(Instant endAt) {
    private static final Duration GRACE = Duration.ofMinutes(15);

    Instant evidenceDeadline() { return endAt.plus(GRACE); }
    boolean overdue(Instant time) { return !time.isBefore(endAt); }
    boolean expired(Instant time) { return !time.isBefore(evidenceDeadline()); }
}
