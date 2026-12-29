package vn.edu.uet.booking.mail;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import vn.edu.uet.booking.BookingRules;
import vn.edu.uet.booking.Db;

/** Plain text is the stored outbox payload and the source for the HTML alternative. */
public final class BookingMailContent {
    private static final DateTimeFormatter DATE_TIME=DateTimeFormatter.ofPattern("HH:mm dd/MM/uuuu").withZone(BookingRules.ZONE);
    static final String FOOTER="StudentHub Demo – Hệ thống mô phỏng phục vụ học tập.";
    private static final String DETAIL="Bạn có thể theo dõi tại Thủ tục hành chính → Danh sách yêu cầu → Chi tiết yêu cầu trên StudentHub Demo.";
    private static final String REVISE="Bạn vui lòng truy cập StudentHub Demo, điều chỉnh đơn đăng ký và gửi lại yêu cầu để được xem xét.";

    private BookingMailContent() {}

    public static String render(Map<String,Object> request, List<Map<String,Object>> sessions,
            List<Map<String,Object>> reception, String name, String role, String eventKey,
            String message, String link, Instant expires, boolean conflictRejection, boolean failedUse) {
        boolean advisor="ADVISOR".equals(role);
        boolean booked=eventKey.startsWith("approved:");
        boolean rejection=eventKey.startsWith("rejected:");
        String event=eventKey.split(":",2)[0];
        boolean studentCancelled="student-cancel".equals(event);
        boolean retry="STUDENT".equals(role) && (failedUse ||
            List.of("rejected","expired","review-expired","conflict","cancel","pdt-session-cancel").contains(event));
        String unitLabel=link==null ? "Đơn vị đại diện" : switch (String.valueOf(request.get("organizationType"))) {
            case "CLASS" -> "Lớp đại diện";
            case "CLUB" -> "Câu lạc bộ";
            default -> "Đơn vị đại diện";
        };
        var text=new StringBuilder((advisor ? "Kính gửi thầy/cô " : "Chào bạn ")+inline(name)+",\n\n");
        if (link!=null) {
            String awaiting=advisor ? "của sinh viên thuộc đơn vị Thầy/Cô phụ trách"
                : "của thành viên đại diện câu lạc bộ do bạn phụ trách";
            if (advisor && "CLASS".equals(request.get("organizationType"))) awaiting="của sinh viên thuộc lớp Thầy/Cô phụ trách";
            text.append(eventKey.endsWith(":0") ? "Phòng Đào tạo thông báo có yêu cầu đăng ký mượn phòng "
                : "Phòng Đào tạo xin nhắc về yêu cầu đăng ký mượn phòng ").append(awaiting).append('.');
        } else if (rejection) {
            if (Boolean.FALSE.equals(request.get("levelOneApproved"))) {
                String approver=switch (String.valueOf(request.get("organizationType"))) {
                    case "CLASS" -> "Cố vấn học tập";
                    case "CLUB" -> "Chủ nhiệm câu lạc bộ";
                    case "OTHER" -> "Giảng viên phụ trách";
                    default -> "Người xác nhận cấp 1";
                };
                text.append(approver).append(" đã từ chối xác nhận yêu cầu đăng ký mượn phòng của bạn.");
            } else {
                text.append("Phòng Đào tạo thông báo yêu cầu đăng ký mượn phòng của bạn chưa được chấp thuận")
                    .append(conflictRejection ? " do trùng lịch sử dụng phòng." : ".");
            }
        } else if (studentCancelled || eventKey.startsWith("p3:return-reminder:")) {
            text.append(message);
        } else {
            text.append(eventIntro(eventKey,message,String.valueOf(request.get("code"))));
        }
        text.append(booked ? "\n\nTHÔNG TIN ĐẶT PHÒNG\n" : "\n\nTHÔNG TIN ĐĂNG KÝ\n")
            .append("Mã yêu cầu: ").append(request.get("code"))
            .append("\nNgười đăng ký: ").append(inline(request.get("studentName")));
        if (request.get("studentCode")!=null) text.append("\nMã sinh viên: ").append(inline(request.get("studentCode")));
        if (request.get("studentClassCode")!=null) text.append("\nLớp: ").append(inline(request.get("studentClassCode")));
        if (request.get("approverName")!=null) text.append("\nNgười xác nhận: ").append(inline(request.get("approverName")));
        text.append('\n').append(unitLabel).append(": ").append(inline(request.get("organizationName")))
            .append("\nMục đích sử dụng: ").append(inline(request.get("purpose")))
            .append(booked ? "\nPhòng: " : "\nPhòng đăng ký: ").append(inline(request.get("roomName")))
            .append("\nSố người tham gia: ").append(request.get("attendees"))
            .append(booked ? "\nNgày và thời gian sử dụng:" : "\nLịch sử dụng đã đăng ký:");
        for (var slot : sessions.isEmpty() ? List.of(request) : sessions)
            range(text,Db.time(slot,"startAt"),Db.time(slot,"endAt"));
        if (booked && !reception.isEmpty()) {
            text.append("\nThời gian nhận phòng:");
            for (var window : reception) range(text,Db.time(window,"opensAt"),Db.time(window,"deadlineAt"));
        }
        if (link!=null) {
            var end = Db.time(request,"confirmationExpiresAt");
            if (end == null) {
                text.append("\n\nHạn xác nhận: ").append(DATE_TIME.format(expires)).append(" (giờ Việt Nam).");
            } else if (request.get("confirmationFirstDeliveredAt") == null) {
                text.append("\n\nHạn xác nhận: 24 giờ kể từ khi email này được gửi thành công, chậm nhất ")
                    .append(DATE_TIME.format(end)).append(" (giờ Việt Nam).")
                    .append("\nLiên kết này có hiệu lực tối đa 8 giờ kể từ khi gửi thành công, trong phạm vi hạn xác nhận.");
            } else {
                text.append("\n\nHạn xác nhận: ").append(DATE_TIME.format(end)).append(" (giờ Việt Nam).")
                    .append("\nHiệu lực liên kết đến: ").append(DATE_TIME.format(expires)).append(" (giờ Việt Nam).");
            }
            text.append("\n\n").append(advisor ? "Kính đề nghị Thầy/Cô" : "Bạn vui lòng")
                .append(" xem xét và xác nhận yêu cầu qua liên kết bên dưới để Phòng Đào tạo tiếp tục xử lý. ")
                .append("Vui lòng đăng nhập bằng tài khoản được giao và sử dụng liên kết một lần trước thời hạn.\n\n")
                .append(link);
        } else if (studentCancelled) {
            text.append("\n\nBạn vui lòng truy cập StudentHub Demo, điều chỉnh đơn đăng ký và gửi lại yêu cầu nếu vẫn có nhu cầu sử dụng phòng.");
        } else if (retry) {
            if (rejection) text.append("\n\nLÝ DO TỪ CHỐI\n").append(inline(message));
            if ("conflict".equals(event)) text.append("\n\nLÝ DO CHƯA CHỐT LỊCH\n")
                .append(inline(message.replace(" Bạn có thể điều chỉnh phòng hoặc thời gian và gửi lại.", "")));
            text.append("\n\n").append(REVISE);
        } else {
            if (booked) text.append("\n\nBạn vui lòng đến gặp nhân viên trực phòng chờ giảng trong thời gian quy định để nhận phòng và thiết bị.");
            text.append("\n\n").append(DETAIL);
        }
        return text.append("\n\nTrân trọng,\nPhòng Đào tạo\n\n").append(FOOTER).append('\n').toString();
    }

    private static String eventIntro(String key,String message,String code) {
        return switch (key.split(":",2)[0]) {
            case "approved" -> "Phòng Đào tạo thông báo yêu cầu đăng ký mượn phòng của bạn đã được phê duyệt. Thông tin đặt phòng như sau:";
            case "review-ready-student" -> "Yêu cầu của bạn đã được xác nhận cấp 1 và đang chờ Phòng Đào tạo xét duyệt.";
            case "expired" -> "Yêu cầu đã hết thời hạn xác nhận cấp 1 do chưa có xác nhận và chưa được chuyển đến Phòng Đào tạo.";
            case "review-expired" -> "Yêu cầu đã hết thời hạn xét duyệt của Phòng Đào tạo.";
            case "conflict" -> "Yêu cầu chưa thể chốt phòng do xung đột lịch hoặc điều kiện sử dụng phòng.";
            default -> inline(message.replace(code+" · ","").replace(code+". ","")
                .replace(" "+code+":",":").replace(" "+code,""));
        };
    }

    private static void range(StringBuilder text,Instant start,Instant end) {
        text.append("\n- ").append(DATE_TIME.format(start)).append(" – ").append(DATE_TIME.format(end));
    }

    private static String inline(Object value) {
        return value==null ? "" : value.toString().replaceAll("\\R+", " ").strip();
    }
}
