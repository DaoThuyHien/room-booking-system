package vn.edu.uet.booking;

import java.time.*;

/** One policy shared by submission, room lookup, final commitment, and tests. */
public final class BookingRules {
    public static final ZoneId ZONE=ZoneId.of("Asia/Ho_Chi_Minh");
    private BookingRules() {}
    public static void validateSlot(Instant start,Instant end,int attendees,Instant now,boolean submission) {
        validateSlot(start,end,attendees,now,submission,QuickDemoPolicy.normal());
    }

    static void validateSlot(Instant start,Instant end,int attendees,Instant now,boolean submission,QuickDemoPolicy policy) {
        if(start==null || end==null || !end.isAfter(start)) throw ApiException.bad("INVALID_INTERVAL","Thời gian kết thúc phải sau thời gian bắt đầu.");
        if(!start.isAfter(now)) throw ApiException.bad("PAST_INTERVAL","Thời gian sử dụng phải nằm trong tương lai.");
        if(submission && start.isBefore(now.plus(policy.lead())))
            throw ApiException.bad(policy.enabled() ? "DEMO_ADVANCE" : "MINIMUM_48_HOURS",policy.enabled()
                ? "Vui lòng gửi trước ít nhất "+policy.lead().toMinutes()+" phút trong chế độ kiểm thử."
                : "Vui lòng đăng ký trước thời điểm sử dụng ít nhất 48 giờ.");
        ZonedDateTime s=start.atZone(ZONE),e=end.atZone(ZONE);
        if (policy.enabled() && !s.toLocalDate().equals(e.toLocalDate()))
            throw ApiException.bad("OPERATING_HOURS","Mỗi phiên sử dụng phải nằm trong cùng một ngày.");
        if(!policy.enabled() && (!s.toLocalDate().equals(e.toLocalDate()) || s.getDayOfWeek()==DayOfWeek.SUNDAY || s.toLocalTime().isBefore(LocalTime.of(7,0)) || e.toLocalTime().isAfter(LocalTime.of(19,0))))
            throw ApiException.bad("OPERATING_HOURS","Chỉ sử dụng phòng từ 07:00–19:00, thứ Hai đến thứ Bảy, trong cùng một ngày.");
        if(attendees<1 || attendees>5000) throw ApiException.bad("INVALID_ATTENDEES","Số người tham dự phải từ 1 đến 5000.");
    }
    public static boolean overlapsWithBuffer(Instant s1,Instant e1,Instant s2,Instant e2) {
        return s1.isBefore(e2.plus(Duration.ofMinutes(15))) && e1.plus(Duration.ofMinutes(15)).isAfter(s2);
    }
}
