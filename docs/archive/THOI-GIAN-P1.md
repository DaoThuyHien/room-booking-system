# Quy định thời gian P1 hiện hành (17/11/2026)

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](../business-process/README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Quy định người dùng thống nhất mới thay thế các mốc trong tài liệu TO-BE gốc. Múi giờ `Asia/Ho_Chi_Minh`.

- Đăng ký mới/điều chỉnh: tối thiểu **48 giờ liên tục** trước giờ bắt đầu, đúng 48 giờ được chấp nhận. Có thể gửi 24/7 kể cả Chủ nhật/ngày lễ. Không kiểm tra lại hạn 48 giờ khi xác nhận hoặc duyệt.
- Mỗi buổi sử dụng nằm trong 07:00–19:00 của một ngày từ thứ Hai đến thứ Bảy. Một đơn có thể gồm nhiều buổi tại cùng một phòng. Kiểm tra sức chứa, lịch đã ghi nhận và khoảng đệm 15 phút cho từng buổi. Độ phủ thời khóa biểu được thông báo riêng và không giới hạn ngày đăng ký.
- CVHT/Chủ nhiệm CLB quyết định 24/7: phát hành liên kết ở giờ 0, xoay token ở giờ 8 và 16, hết hạn ở giờ 24. Mỗi token một lần; đúng thời điểm hết hạn bị từ chối. Chấp thuận chuyển PĐT ngay, từ chối kết thúc timer; không tự xác nhận.
- PĐT xem đơn 24/7; chỉ **phê duyệt/từ chối** trong khoảng `[07:00,17:00)` thứ Hai–thứ Bảy, trừ ngày lễ. 17:00 là giờ đóng cửa. Nếu đã đến giờ sử dụng, không được quyết định/chốt lịch quá khứ.
- Từ thời điểm chuyển PĐT, sau **3 giờ làm việc** nhắc một lần. Khi đủ **6 giờ làm việc** và chưa có quyết định cấp 2, yêu cầu chuyển sang `REVIEW_EXPIRED`, rời hàng đợi và không thể được phê duyệt hoặc từ chối. Sinh viên nhận kết quả qua email và thông báo hệ thống. PĐT chỉ nhận thông báo hệ thống. Lịch đã duyệt của đơn gốc được giữ nếu đơn điều chỉnh quá hạn.
- Ví dụ thứ Bảy 16:00: mốc 3 giờ là thứ Hai 09:00, mốc 6 giờ là thứ Hai 12:00. Nếu thứ Hai là ngày lễ, chuyển thành thứ Ba cùng giờ.

## Lưu bền và tương thích đơn cũ

Flyway V4 chỉ bổ sung bảng/cột; không xóa đơn, token, lịch hay process key. Đơn mới lưu chu kỳ 8 giờ tại lúc gửi. Đơn cũ có liên kết/process đang chạy giữ chu kỳ đã lưu (có thể 12/24/36 giờ) đến kết thúc; không âm thầm rút ngắn liên kết đã phát hành. Chỉnh sửa/gửi lại tạo đơn mới theo chính sách 48 giờ/8 giờ.

`review_started_at`, `pdt_remind_at`, `pdt_overdue_at` lưu thời điểm tuyệt đối tính một lần theo lịch ngày nghỉ lúc chuyển PĐT, không tính lại sau restart. Với đơn cũ đang chờ PĐT, dùng `confirmed_at` (hoặc `created_at` nếu thiếu) làm mốc gốc, không dùng giờ restart. Lịch ngày lễ đổi sau đó không đặt lại deadline đã lưu; quyền quyết định kiểm tra lịch nghỉ hiện hành.

Process Camunda riêng `studenthub-pdt-working-sla` dùng hai timer tuyệt đối cho mốc 3/6 giờ, hỗ trợ cả instance P1 cũ. Dispatch message bền vững và idempotent; job lặp không phát lại thông báo. Khi có quyết định, hủy hoặc quá hạn, tiến trình SLA được dọn dẹp. API kiểm tra cùng deadline dưới khóa giao dịch trước khi lưu quyết định. Quyết định đã lưu trước hạn vẫn được Camunda xử lý. Bộ đối soát hậu kiểm deadline đã lưu kể cả khi broker tạm ngừng hoặc tiến trình cũ đã xong. Timer tương thích của model P1 cũ có thể thức dậy nhưng chỉ đối chiếu deadline đã lưu, không phát thêm email ngoài hai mốc.

## Ngày nghỉ lễ

Cấu hình trong PostgreSQL, bảng `business_holidays`, không hardcode lịch lễ hằng năm:

```sql
INSERT INTO business_holidays(holiday_date,description)
VALUES ('2027-01-01','Tết Dương lịch')
ON CONFLICT (holiday_date) DO UPDATE SET description=excluded.description;
```

Cấu hình lịch năm trước khi nhận đơn để deadline nhất quán. API `GET /api/time-policy` cho biết giờ server, múi giờ, ngày nghỉ và khả năng xét duyệt hiện tại; không có endpoint ghi lịch lễ công khai.

## Kiểm thử

`BusinessCalendarTest`: ranh giới 07:00/17:00, thứ Bảy/Chủ nhật, ngày lễ, mốc 3/6 giờ, giữ nano giây, gửi Chủ nhật, đúng/dưới 48 giờ. `CurrentConfirmationDeadlineTest`: deadline 8/16/24 và restart; `BookingDeadlinePersistenceTest`: bảo toàn liên kết cũ 12 giờ. Script REST/trình duyệt kiểm tra chặn PĐT ngoài giờ; các ca phê duyệt cần chạy lại trong giờ làm việc và được báo rõ khi không chạy. Không dùng cấu hình giả giờ cho production.

Có thể dùng `CONFIRMATION_DURATION=PT10S` chỉ trong demo/test để kiểm tra timer token bằng Camunda thật. SLA PĐT vẫn tính 3/6 giờ làm việc, không bị biến này rút ngắn.

V16 mở rộng trạng thái và thêm chỉ mục deadline đang chờ. Đối soát ở runtime chỉ chuyển các đơn đang chờ đủ hạn và chưa có quyết định cấp 2. Các cảnh báo `PDT_OVERDUE` lịch sử được giữ nguyên và không được dùng làm căn cứ thay cho deadline.


### Cập nhật Windows lên 02E

Sao lưu PostgreSQL và kiểm tra danh mục bản sao bằng `pg_restore --list` theo hướng dẫn PowerShell trong [HANDOVER](HANDOVER.md#8-cập-nhật-windows-và-chạy-cloud). Dùng đúng Compose project, cấu hình cục bộ và volumes hiện tại. Cập nhật nhánh `studenthub-p1-p2-recovered` theo fast-forward, build lại backend/frontend và đợi health `UP`. Với lệnh kiểm tra Flyway ở HANDOVER, kết quả mong đợi là **V1–V16** đều thành công. Khi có lỗi build hoặc migration, dừng và kiểm tra log backend thay vì sửa migration đã áp dụng. Sau khi backend khởi động, kiểm tra hàng đợi PĐT và thông báo quá hạn của sinh viên. Các yêu cầu đã đủ hạn và chưa có quyết định sẽ được đối soát khi chạy.
