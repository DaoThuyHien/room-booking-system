# Bộ chọn ngày giờ trong biểu mẫu mượn phòng

Thay hai `datetime-local` của `CreateRequest` bằng React `BookingDateTimePicker`. Không đổi các biểu mẫu khác, quy trình CVHT/PĐT, backend, sức chứa, kiểm tra lịch hoặc đệm 15 phút. Không thêm thư viện runtime.

- Calendar dùng button có `disabled` thật; ngày trong quá khứ, Chủ nhật và ngày không còn khung giờ bắt đầu hợp lệ đều không chọn được.
- Giờ/phút dùng option có thuộc tính `disabled`; ngày biên vẫn chọn được nếu còn ít nhất một phút hợp lệ. Không dùng disabled của bộ chọn datetime mặc định Chrome.
- Độ chính xác một phút: `ceil((now + 48h) / 60000) * 60000`. Ví dụ 18/11/2026 14:30:25 → 20/11/2026 14:31, không nhận 14:30.
- Bắt đầu 07:00–18:59 để còn một thời gian kết thúc hợp lệ. Kết thúc sau bắt đầu, cùng ngày và không quá 19:00; dropdown kết thúc chỉ có giờ/phút hợp lệ. Không áp bước nhảy 15 phút.
- Nhập trực tiếp `YYYY-MM-DD HH:mm`; giá trị sai không tự sửa, có lỗi ngay dưới trường. Đổi bắt đầu mà kết thúc cũ không hợp lệ sẽ hiện lỗi, yêu cầu người dùng chọn lại; không âm thầm dịch giờ kết thúc.
- Định kỳ mỗi giây, khi mở picker, focus, đổi visibility và ngay trong handler đều lấy thời gian mới. Lựa chọn vừa hết hạn sẽ chặn tra cứu/gửi.
- Chuỗi giờ luôn là giờ Việt Nam (UTC+7); parse/so sánh dùng epoch UTC, không dùng múi giờ hệ điều hành. Payload vẫn giữ định dạng API hiện tại `+07:00`.
- Đổi thời gian/sức chứa, tải đơn khác để điều chỉnh hoặc thời gian vừa hết hợp lệ đều xóa kết quả phòng và phòng chọn. Mã phiên tra cứu ngăn phản hồi cũ khôi phục kết quả sau khi tiêu chí đã đổi.
- Đơn cũ có giây/phần giây được hiển thị nguyên giá trị theo UTC+7 và phải chọn lại đến phút trước khi gửi điều chỉnh; không âm thầm cắt bỏ giây.
- Backend tiếp tục kiểm tra mọi điều kiện, frontend không thay thế kiểm tra phía server.

## Kiểm thử

```sh
npm test --prefix frontend
npm run build --prefix frontend
# Với frontend đang chạy, cùng test dependencies như tests/browser/ui_p1.cjs:
BASE_URL=http://localhost:5173 node tests/browser/booking_picker.cjs
```

Trên PowerShell đặt `$env:BASE_URL = "http://localhost:5173"` trước khi chạy Node.

7 nhóm unit test bao gồm ranh giới 48 giờ với giây/millisecond, quá khứ/ngày không còn giờ hợp lệ/Chủ nhật, disabled giờ và phút riêng, 07:00/19:00, kết thúc cùng ngày, thời gian trôi và parse độc lập timezone.

Kiểm thử Chromium dùng API fixture rõ ràng, fake clock, timezone `America/Los_Angeles`, viewport 1440px và 390px. Kiểm tra disabled DOM thật; chọn 14:31/14:32; lọc giờ kết thúc; hết hạn khi mở lâu/focus/visibility/mở picker; xóa kết quả và bỏ qua response chậm; hiển thị đúng giờ lưu của đơn điều chỉnh đã hết hợp lệ; nhập sai không gửi API; không tràn ngang/không lỗi JavaScript. Đây là kiểm thử frontend, không tuyên bố là kiểm thử backend mới. Suite P1 thật hiện có vẫn chạy trong CI.
