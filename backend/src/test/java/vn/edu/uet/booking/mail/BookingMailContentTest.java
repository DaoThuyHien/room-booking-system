package vn.edu.uet.booking.mail;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class BookingMailContentTest {
    private final Instant start=Instant.parse("2026-12-03T08:00:00Z");
    private final Instant end=Instant.parse("2026-12-03T09:30:00Z");
    private final Map<String,Object> slot=Map.of("startAt",start,"endAt",end);
    private final Map<String,Object> request=Map.of("code","QA-1","organizationType","CLUB","organizationName","CLB Demo",
        "studentName","Sinh viên mẫu","roomName","202-A","purpose","<img src=x onerror=alert(1)>","attendees",20);
    private final String link="https://studenthub.example/requests/1#token=fixture";

    @Test void signerGreetingsAndConfirmationLink() {
        for (var role:List.of("ADVISOR","CLUB_MANAGER")) {
            String text=BookingMailContent.render(request,List.of(slot),List.of(),"Người xác nhận",role,
                "confirmation:1:0","",link,end,false,false);
            assertThat(text).startsWith(role.equals("ADVISOR") ? "Kính gửi thầy/cô Người xác nhận," : "Chào bạn Người xác nhận,")
                .contains("Hạn xác nhận: 16:30 03/12/2026",link,"Trân trọng,\nPhòng Đào tạo")
                .doesNotContain("(CVHT)","(CHỦ NHIỆM CLB)");
            assertThat(BookingMailHtml.render(text,link)).contains("href=\""+link+"\"","Mở trang xác nhận yêu cầu",
                "&lt;img src=x onerror=alert(1)&gt;","THÔNG TIN ĐĂNG KÝ").doesNotContain("<img src=x");
        }
    }

    @Test void bookingUsesOfficialReceptionWindowAndConflictUsesTheStoredReason() {
        String confirmed=BookingMailContent.render(request,List.of(slot),
            List.of(Map.of("opensAt",start.minusSeconds(1800),"deadlineAt",start.plusSeconds(1800))),
            "Sinh viên mẫu","STUDENT","approved:1","",null,null,false,false);
        assertThat(confirmed).startsWith("Chào bạn Sinh viên mẫu,").contains("THÔNG TIN ĐẶT PHÒNG",
            "14:30 03/12/2026 – 15:30 03/12/2026","Danh sách yêu cầu → Chi tiết yêu cầu");
        String reason="Phòng 202-A không đáp ứng khoảng đệm 15 phút.";
        String rejected=BookingMailContent.render(request,List.of(slot),List.of(),"Sinh viên mẫu","STUDENT",
            "rejected:1",reason,null,null,true,false);
        assertThat(rejected).contains("chưa được chấp thuận do trùng lịch","LÝ DO TỪ CHỐI\n"+reason)
            .doesNotContain("THÔNG TIN ĐẶT PHÒNG");
    }
    @Test void unsuccessfulStudentEmailsShareOneInstructionAndNameTheDecisionStage() {
        String instruction="Bạn vui lòng truy cập StudentHub Demo, điều chỉnh đơn đăng ký và gửi lại yêu cầu để được xem xét.";
        String reason="Phòng nghỉ điện theo lịch bảo trì.";
        for (var expected:Map.of("CLASS","Cố vấn học tập","CLUB","Chủ nhiệm câu lạc bộ","OTHER","Giảng viên phụ trách").entrySet()) {
            var signed=new java.util.HashMap<>(request);
            signed.put("organizationType",expected.getKey());
            signed.put("levelOneApproved",false);
            String body=BookingMailContent.render(signed,List.of(slot),List.of(),"Sinh viên mẫu","STUDENT",
                "rejected:1",reason,null,null,false,false);
            assertThat(body).contains(expected.getValue()+" đã từ chối xác nhận",reason)
                .doesNotContain("Phòng Đào tạo thông báo yêu cầu").containsOnlyOnce(instruction);
        }
        for (var expected:Map.of("expired","thời hạn xác nhận cấp 1","review-expired","thời hạn xét duyệt của Phòng Đào tạo",
                                "conflict",reason,"cancel",reason,"pdt-session-cancel",reason).entrySet()) {
            String body=BookingMailContent.render(request,List.of(slot),List.of(),"Sinh viên mẫu","STUDENT",
                expected.getKey()+":1",reason,null,null,false,false);
            assertThat(body).contains(expected.getValue()).containsOnlyOnce(instruction);
        }
        assertThat(BookingMailContent.render(request,List.of(slot),List.of(),"Sinh viên mẫu","STUDENT",
            "p2:1:overdue:2",reason,null,null,false,true)).contains(reason).containsOnlyOnce(instruction);
        assertThat(BookingMailContent.render(request,List.of(slot),List.of(),"Sinh viên mẫu","STUDENT",
            "p3:1:extension:2","Đã gia hạn.",null,null,false,false)).doesNotContain(instruction);
    }
}
