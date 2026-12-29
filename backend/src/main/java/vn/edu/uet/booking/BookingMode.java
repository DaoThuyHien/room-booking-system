package vn.edu.uet.booking;

import java.time.*;
import java.time.temporal.TemporalAdjusters;
import java.util.*;

public enum BookingMode {
    SINGLE_DAY, CONSECUTIVE_DAYS, DAILY_WINDOW;

    public record Slot(Instant start, Instant end) {}

    public List<Slot> sessions(Instant start, Instant end, int attendees, Instant now, boolean submission) {
        return sessions(start,end,attendees,now,submission,QuickDemoPolicy.normal());
    }

    public List<Slot> sessions(Instant start, Instant end, int attendees, Instant now, boolean submission,
                              QuickDemoPolicy policy) {
        if (SINGLE_DAY == this || start == null || end == null) {
            BookingRules.validateSlot(start, end, attendees, now, submission,policy);
            return List.of(new Slot(start, end));
        }
        var zone = BookingRules.ZONE;
        var first = start.atZone(zone);
        var last = end.atZone(zone);
        var firstDay = first.toLocalDate();
        var lastDay = last.toLocalDate();
        if (!lastDay.isAfter(firstDay))
            throw ApiException.bad("INVALID_END_DATE", "Ngày kết thúc phải sau ngày bắt đầu.");
        // Test before expanding, including for arbitrarily distant end dates.
        if (policy.enabled() && lastDay.isAfter(firstDay.plusDays(6)))
            throw ApiException.bad("DEMO_DAY_SPAN","Chọn tối đa bảy ngày cho một đơn kiểm thử.");
        if (!policy.enabled() && !lastDay.isBefore(firstDay.with(TemporalAdjusters.nextOrSame(DayOfWeek.SUNDAY))))
            throw ApiException.bad("SUNDAY_IN_RANGE", "Khoảng ngày sử dụng không được chứa Chủ nhật.");

        var slots = new ArrayList<Slot>();
        for (var day = firstDay; !day.isAfter(lastDay); day = day.plusDays(1)) {
            var from = this == DAILY_WINDOW || day.equals(firstDay) ? first.toLocalTime() : policy.enabled() ? LocalTime.MIDNIGHT : LocalTime.of(7, 0);
            var until = this == DAILY_WINDOW || day.equals(lastDay) ? last.toLocalTime() : policy.enabled() ? LocalTime.of(23,59) : LocalTime.of(19, 0);
            var slot = new Slot(day.atTime(from).atZone(zone).toInstant(), day.atTime(until).atZone(zone).toInstant());
            BookingRules.validateSlot(slot.start(), slot.end(), attendees, now, submission,policy);
            slots.add(slot);
        }
        return slots;
    }
}
