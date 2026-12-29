package vn.edu.uet.booking;

import java.time.Instant;

record HandoverWindow(Instant opensAt, Instant deadlineAt) {
    static Instant pickupDeadline(Instant start, Instant end) {
        Instant normal = start.plusSeconds(1800);
        return end.isBefore(normal) ? end : normal;
    }

    boolean contains(Instant time) { return !time.isBefore(opensAt) && !expired(time); }
    boolean expired(Instant time) { return !time.isBefore(deadlineAt); }
}
