# Thiết bị phòng trong StudentHub Demo

Mở **Thủ tục hành chính → Quản lý mượn phòng**. PĐT chọn **Quản lý thiết bị phòng** để thiết lập số lượng danh mục cho từng phòng và theo dõi kiểm kê. Nhân viên chọn **Kiểm kê thiết bị** để ghi nhận kết quả thực tế. Khi tra phòng khả dụng, sinh viên có thể mở dòng tình trạng để xem tên và trạng thái theo nhóm thiết bị.

Flyway V21 bổ sung `equipment_types`, `room_equipment` và `room_equipment_history`. Migration chỉ tạo tám nhóm đèn chiếu sáng, quạt, điều hòa, bàn ghế, bảng, máy chiếu, loa và micro. Số lượng danh mục từng phòng được PĐT nhập. Số thực tế, tốt, hỏng và bảo trì bằng rỗng cho đến lần kiểm kê đầu tiên. Số thực tế bằng tổng số tốt, hỏng và đang bảo trì. Số thiếu bằng chênh lệch dương giữa danh mục và thực tế. Mỗi lần lưu ghi người thực hiện, thời điểm và giá trị tại thời điểm đó. Bản ghi danh mục hoặc kiểm kê cũ trên màn hình phải được tải lại trước khi ghi đè một bản mới hơn.

Bàn giao P2 và bàn giao phòng thay thế lưu cả kết quả thực địa và bản chụp danh mục lúc bàn giao. Nhân viên có thể ghi kiểm kê liên kết với hồ sơ sự cố P3 đã được kiểm tra hoặc hồ sơ P4 đã có kết quả kiểm tra. Quan hệ này dùng phòng ghi trong hồ sơ, kể cả khi phòng trả khác phòng ban đầu. Bảng trả phòng đối chiếu với biên bản bàn giao gần nhất của phiên. Cập nhật kiểm kê là thao tác riêng của nhân viên. Chặn an toàn, lịch và điều kiện xác nhận P1–P4 tiếp tục dùng quy tắc hiện hành.

## API

| Phương thức | Đường dẫn dưới `/api` | Vai trò và dữ liệu |
| --- | --- | --- |
| GET | `/room-equipment/summaries` | Sinh viên đọc tình trạng theo phòng được phép mượn, tên và trạng thái nhóm thiết bị |
| GET | `/room-equipment` | PĐT và nhân viên đọc danh sách phòng, tòa, tình trạng và lần kiểm kê gần nhất |
| GET | `/room-equipment/{room}` | PĐT và nhân viên đọc nhóm, số lượng hiện hành và tối đa 100 mốc lịch sử gần nhất |
| PUT | `/room-equipment/{room}/catalog/{type}` | PĐT nhập `standardCount` và `revision`. Dùng `revision: 0` khi thêm nhóm mới |
| PUT | `/room-equipment/{room}/inventory/{type}` | Nhân viên nhập `actualCount`, `goodCount`, `damagedCount`, `maintenanceCount`, `revision`, tùy chọn `note` và một trong `incidentId`, `returnSessionId` |

Hai thao tác ghi trả HTTP 204 khi thành công. HTTP 400 báo dữ liệu không hợp lệ. HTTP 403 báo sai quyền. HTTP 409 yêu cầu tải lại danh mục hoặc kết quả kiểm kê mới hơn.

Số lượng trong ảnh kiểm thử lấy từ các phòng QA tổng hợp. Trên website Windows, phòng chưa có dữ liệu hiện **Chưa xác minh thiết bị**. Không cần nạp fixture để nâng cấp. [Hướng dẫn Windows](../testing/P3A-QA-WINDOWS.md)

V22 thêm cờ nguồn danh mục minh họa. API chi tiết vẫn dành cột số lượng thực tế cho kiểm kê. Công cụ opt-in bổ sung danh mục minh họa theo sức chứa cho phòng được phép mượn. [Cập nhật và nạp dữ liệu minh họa](../archive/FINAL-BO-SUNG-2.md)
