package vn.edu.uet.booking;

import java.time.*;
import java.util.Set;

/** Vietnam working clock: [07:00,17:00), Mon-Sat excluding configured holidays. */
public final class BusinessCalendar {
    public static final ZoneId ZONE=ZoneId.of("Asia/Ho_Chi_Minh");
    private final Set<LocalDate> holidays;
    public BusinessCalendar(Set<LocalDate> holidays) { this.holidays=Set.copyOf(holidays); }
    private boolean workingDay(LocalDate date) { return date.getDayOfWeek()!=DayOfWeek.SUNDAY && !holidays.contains(date); }
    public boolean isWorking(Instant instant) {
        var t=instant.atZone(ZONE);
        return workingDay(t.toLocalDate()) && !t.toLocalTime().isBefore(LocalTime.of(7,0)) && t.toLocalTime().isBefore(LocalTime.of(17,0));
    }
    public Instant addWorkingHours(Instant start,int hours) {
        return shiftWorking(start, Duration.ofHours(hours), false);
    }

    public Instant beforeWorking(Instant end, Duration duration) {
        return shiftWorking(end, duration, true);
    }

    private Instant shiftWorking(Instant start, Duration remaining, boolean backward) {
        if (remaining.isNegative()) throw new IllegalArgumentException("Negative working duration");
        if (remaining.isZero()) return start;
        var date = start.atZone(ZONE).toLocalDate();
        Instant cursor = start;
        while (true) {
            var open = date.atTime(7,0).atZone(ZONE).toInstant();
            var close = date.atTime(17,0).atZone(ZONE).toInstant();
            if (workingDay(date)) {
                Instant from = backward ? earlier(cursor, close) : later(cursor, open);
                Duration available = backward ? Duration.between(open, from) : Duration.between(from, close);
                if (available.compareTo(remaining) >= 0)
                    return backward ? from.minus(remaining) : from.plus(remaining);
                if (available.isPositive()) remaining = remaining.minus(available);
            }
            date = date.plusDays(backward ? -1 : 1);
        }
    }

    boolean hasHolidayBetween(Instant start, Instant end) {
        var first = start.atZone(ZONE).toLocalDate();
        var last = end.atZone(ZONE).toLocalDate();
        return holidays.stream().anyMatch(day -> !day.isBefore(first) && !day.isAfter(last));
    }

    public Duration workingTime(Instant start, Instant end) {
        if (!start.isBefore(end)) return Duration.ZERO;
        Duration total = Duration.ZERO;
        var last = end.atZone(ZONE).toLocalDate();
        for (var day = start.atZone(ZONE).toLocalDate(); !day.isAfter(last); day = day.plusDays(1)) {
            if (!workingDay(day)) continue;
            var open = later(start, day.atTime(7,0).atZone(ZONE).toInstant());
            var close = earlier(end, day.atTime(17,0).atZone(ZONE).toInstant());
            if (open.isBefore(close)) total = total.plus(Duration.between(open, close));
        }
        return total;
    }

    /** End of the last nonempty interval before use, even when use starts at opening. */
    public Instant reviewCutoff(Instant use) {
        var day = use.atZone(ZONE).toLocalDate();
        while (true) {
            if (workingDay(day) && use.isAfter(day.atTime(7,0).atZone(ZONE).toInstant()))
                return earlier(use, day.atTime(17,0).atZone(ZONE).toInstant());
            day = day.minusDays(1);
        }
    }

    public static Instant earlier(Instant a, Instant b) { return a.isBefore(b) ? a : b; }
    public static Instant later(Instant a, Instant b) { return a.isAfter(b) ? a : b; }
}
