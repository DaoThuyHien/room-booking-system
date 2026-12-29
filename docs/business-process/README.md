# Quy trình mượn phòng học và hội trường

[Quay về mục lục](../README.md) · [Mô hình BPMN thực thi](../../backend/src/main/resources/bpmn/)

## AS-IS · Quy trình trước khi số hóa

Sinh viên tra cứu lịch, chuẩn bị đơn giấy, xin chữ ký và chờ Phòng Đào tạo duyệt. Nhân viên bàn giao, nhận lại phòng và ghi nhận sự cố. Sơ đồ dưới đây trình bày hiện trạng theo phân tích của nhóm.

![Năm chặng trong quy trình thủ công](blueprint-as-is.webp)

## TO-BE · Quy trình đề xuất

Ba chặng đầu của bản thiết kế thuộc P1. Ba chặng sau lần lượt tương ứng P2, P3 và P4. Hình giữ nguyên nội dung thiết kế của nhóm. Bảng bên dưới giải thích các thay đổi khi triển khai.

![Sáu chặng trong quy trình đề xuất](blueprint-to-be.webp)

## Đối chiếu với bản triển khai

| Vị trí trong đặc tả ban đầu | Quy tắc cần dùng khi chạy thử |
| --- | --- |
| P1 · BR16 | Hạn xác nhận là mốc đến trước giữa 24 giờ sau lần gửi email thành công đầu tiên và hạn bảo đảm còn 30 phút làm việc cho Phòng Đào tạo. Chỉ nhắc ở giờ thứ 8 và 16 nếu hồ sơ còn hiệu lực. |
| P1 · BR17, BR19, BR41 | FIFO chỉ áp dụng với hồ sơ đủ điều kiện cạnh tranh cùng tài nguyên và thời gian, kể cả khoảng đệm. Xếp theo thời điểm đăng ký, sau đó thời điểm xác nhận và mã định danh. |
| P1 · BR19 | Phòng Đào tạo có tối đa 10 giờ làm việc, có thể ngắn hơn theo giờ sử dụng. Nhắc sau 3, 6 và 9 giờ làm việc nếu hồ sơ còn hiệu lực. |
| P2 · BR26, BR40 | Mở nhận phòng sớm nhất 30 phút trước giờ bắt đầu, còn phụ thuộc ca trước và điều kiện an toàn. Đóng tại mốc sớm hơn giữa giờ bắt đầu cộng 30 phút và giờ kết thúc. Đúng mốc đóng đã quá hạn. |
| P3–P4 · BR33–BR35 | Với lượt thông thường, hệ thống nhắc khi hết giờ sử dụng hiện hành. Sinh viên có thể gửi muộn trước khi hết 15 phút tiếp theo. Đến hạn mà chưa có minh chứng hợp lệ, lượt kết thúc với kết quả “Không gửi minh chứng”. Đây không phải xác nhận an toàn. Nếu gửi hợp lệ, nhân viên vẫn phải hậu kiểm. |

**Ví dụ** · Lượt từ 09:00 đến 10:00 có thể mở nhận từ 08:30 nếu đủ điều kiện. Lúc 09:30 đã hết hạn nhận. Nếu đã nhận và không gia hạn, sinh viên phải gửi minh chứng trước 10:15.

Nguồn đối chiếu gồm [quy tắc P1](FINAL-P1-DYNAMIC-SLA-WINDOWS.md), [quy tắc P2–P4](P234-DEADLINES-WINDOWS.md) và [kiểm tra FIFO trong BookingService](../../backend/src/main/java/vn/edu/uet/booking/BookingService.java#L548-L561).

## Tài liệu liên quan

[Đặc tả P1](P1-NGHIEP-VU.md) · [Bàn giao](P2-BAN-GIAO.md) · [Sử dụng phòng](P3-SU-DUNG-PHONG.md) · [Trả phòng](P4-TRA-PHONG.md)
