# P4 · Trả phòng, kiểm tra và hoàn tất

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

P4 tiếp nối hồ sơ P3 của từng phiên. Căn cứ nghiệp vụ là BR33–BR42, EX13 và các mục 9.4, 10.6, 10.8 của TO-BE Final. Sinh viên gửi một hoặc nhiều ảnh hợp lệ. Khi phải dừng vì mất an toàn, nhân viên bổ sung biên bản thay thế khi điều kiện cho phép. P4 giữ riêng giờ gửi, giờ kết thúc thực tế, giờ kiểm tra và giờ xác nhận.

| Nút hoặc nhánh TO-BE | Executable `studenthub-room-return` |
| --- | --- |
| `Activity_0v9zf9v`, `Activity_10m67rc`, `Activity_0vlas9v` | P3 lưu hồ sơ chờ kiểm tra và thông báo nhân viên. Message `room-return-ready` kích hoạt P4 sau khi P3 sẵn sàng. `p4.bind` liên kết đúng phiên. |
| `Activity_059r17z`, `Gateway_0r0xe3i` | API ghi kiểm tra thực tế. Message `room-return-inspected` và `p4.inspect` đưa kết quả vào gateway có bất thường. |
| `Activity_0ns2wbn` | API lưu cách xử lý hoặc bộ phận tiếp nhận và thông báo theo quyền. `p4.follow-up` đối soát trước khi chờ xác nhận. |
| `Activity_1dwyze0` | Nhân viên xác nhận tiếp nhận lại phòng và thiết bị. Sau khi lưu, dispatcher phát `room-return-confirmed`. |
| `Activity_0btimk4`, `Activity_14ne6xg`, `Activity_1og2ugy` | `p4.complete` cập nhật kết quả phiên, căn cứ bàn giao ca sau, tổng hợp toàn đơn và thông báo trong một giao dịch. |
| `Event_1vb88oe` | Kết thúc process P4 của phiên. |

## Vận hành

- Nhân viên dùng **Thủ tục hành chính → Quản lý mượn phòng → Trả phòng**. Kiểm tra và xác nhận tiếp nhận là hai thao tác. Hồ sơ gồm minh chứng, biên bản P2 và các lần chuyển phòng P3, tình trạng thiết bị, bất thường và lịch bị ảnh hưởng.
- Sinh viên xem kết quả trong chi tiết đơn. PĐT xem hồ sơ bất thường qua thông báo. Ảnh có kiểm tra quyền và không cache. CVHT và chủ nhiệm CLB giữ phạm vi xác nhận cấp 1.
- Trả muộn tính từ giờ kết thúc sử dụng thực tế so với giờ hết hạn hiệu lực. Ca tiếp theo ngay sau khoảng đệm được ưu tiên. P3/P4 giữ chặn bàn giao khi ca trước chưa được xác nhận. Lịch đã chốt và khoảng đệm còn hiệu lực sau hoàn tất. Khi dùng muộn, hệ thống áp dụng thêm đủ 15 phút từ giờ kết thúc thực tế, giữ booking khác và thông báo ca bị ảnh hưởng.
- Phòng chưa đủ an toàn có chặn riêng của P4. Chỉ PĐT gỡ chặn sau kiểm tra. Khóa P2/P3 và trạng thái bảo trì giữ hiệu lực riêng. Bất thường đã chuyển phối hợp được lưu sau hoàn tất.
- Toàn đơn chỉ có `completedAt` khi tất cả phiên đã hoàn tất hoặc ngày giữa của lượt liên tục đã được đóng và kiểm tra theo P2. Phiên chưa dùng hoặc bàn giao thất bại chưa đủ điều kiện hoàn tất toàn đơn. Quyết định P1 được giữ.
- MailPolicy tiếp tục áp dụng. Sinh viên nhận email hoàn tất. Nhân viên và PĐT nhận thông báo trên website.

## API và dữ liệu

`GET /api/returns` liệt kê hồ sơ. `GET /api/returns/{sessionId}` lấy chi tiết. `GET /api/returns/{sessionId}/photos/{position}` lấy ảnh theo quyền. `POST /api/returns/{sessionId}/actions` dùng `operationId` để chống lặp, nhận `INSPECT`, `CONFIRM` từ nhân viên và `CLEAR_SAFETY` từ PĐT. Worker hoàn tất an toàn khi chạy lại.

V20 bổ sung kiểm tra, xác nhận, audit, chặn phòng, lịch bị ảnh hưởng, liên kết workflow và hoàn tất toàn đơn. V1–V19 giữ nguyên. [Kiểm thử nhanh](../deployment/DEMO-MODE.md) · [Hồ sơ thuyết trình](../testing/DU-LIEU-MINH-HOA-P4.md)

## Bằng chứng QA Cloud

Trong lượt chạy với đồng hồ thực của Demo, PostgreSQL ghi đủ mã instance P1, P2, P3 và P4 cho các đơn sau.

| Mã QA | Kết quả |
| --- | --- |
| P1-000009 | Hoàn tất toàn đơn qua ảnh hợp lệ và xác nhận của nhân viên |
| P1-000010 | Hoàn tất toàn đơn sau gia hạn |
| P1-000011 | Hoàn tất toàn đơn với ngoại lệ an toàn, giữ khóa phòng P3 |
| P1-000012 | Hoàn tất toàn đơn sau xử lý sự cố nhỏ |
| P1-000013 | Phiên đầu hoàn tất, toàn đơn hai phiên vẫn mở |
| P1-000014 | Hoàn tất toàn đơn trả muộn, ghi thất lạc thiết bị và khôi phục sau restart |

QA Normal nâng từ V19 lên V20 và đối chiếu nguyên vẹn dữ liệu đơn, hồ sơ trả phòng, ảnh cũ. REST P1 đạt 20/20. Các mốc lưu trên database là PT8H, bàn giao ±30 phút và SLA 3/6 giờ trong ca làm việc. Kiểm tra 02E giữ quyết định ghi đúng hạn qua gián đoạn Camunda. Chromium kiểm tra nhận và hoàn tất P4, Outbox và các hồ sơ minh họa. Maven đạt 52/52, frontend đạt 14/14 và build thành công. Windows/Gmail chưa được xác minh trực tiếp.
