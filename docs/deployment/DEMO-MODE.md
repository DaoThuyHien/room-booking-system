# Demo Mode · Kiểm thử nhanh P1–P4

Website chính ở `http://localhost:5173` dùng thời gian thực và cấu hình Gmail SMTP hiện có. Demo chạy project `studenthub-quick-demo`, frontend `http://localhost:15303`, API `http://localhost:18303`, database `studenthub_quick_demo`, Camunda và volume riêng. Backend kiểm tra cấu hình cô lập trước khi khởi tạo, chỉ dùng OUTBOX và đồng hồ thực. Các tài khoản do hệ thống khởi tạo. [Tài khoản demo](TAI-KHOAN-DEMO.md)

| Ràng buộc | Normal | Demo mặc định |
| --- | --- | --- |
| Gửi trước | 48 giờ | 3 phút |
| Hạn link / nhắc / quá hạn xác nhận | Tối đa 8 giờ / 8 và 16 giờ nếu còn hiệu lực / tối đa 24 giờ theo V27 | 3 phút / 3 và 6 phút / 9 phút |
| Nhắc và quá hạn PĐT | Nhắc sau 3, 6, 9 giờ làm việc nếu còn hiệu lực. Hạn tối đa 10 giờ làm việc | 3 và 6 phút thực |
| Giờ sử dụng và xét duyệt | Theo nghiệp vụ | 24/7, từng phiên nằm trong ngày |
| Nhận phòng | [Cửa sổ V28](../business-process/P234-DEADLINES-WINDOWS.md) | Áp dụng cùng cửa sổ |
| Khoảng đệm | 15 phút | 15 phút |
| Phiên đăng nhập | 30 phút | 30 phút |

Cửa sổ nhận và khoảng đệm giữ cùng ràng buộc PostgreSQL. Demo có nhãn và chọn giờ theo phút. Các kiểm thử Cloud dùng mức gửi trước 1 phút để rút ngắn chờ. P2–P4, phân quyền, minh chứng và an toàn chạy cùng mã nghiệp vụ.

## 1. Khởi chạy

Chạy **một dòng PowerShell** từ repository. Tiếp tục khi script báo Demo sẵn sàng và trình duyệt mở được cổng 15303. Nếu lỗi, giữ volume và kiểm tra Docker Desktop, Compose v2.24.4 trở lên và log của project Demo.

```powershell
.\tools\demo\quick-demo.ps1 -Action Start
```

Để có thêm thời gian thao tác, dán **nguyên khối** sau. Các giá trị dùng ISO 8601 và áp dụng cho lượt nghiệp vụ mới. Tiếp tục khi script báo sẵn sàng. Nếu thời lượng không hợp lệ, sửa biến rồi chạy lại Start.

```powershell
$env:QUICK_DEMO_LEAD = 'PT4M'
$env:QUICK_DEMO_CONFIRMATION = 'PT5M'
$env:QUICK_DEMO_REVIEW_REMINDER = 'PT5M'
$env:QUICK_DEMO_REVIEW_DEADLINE = 'PT10M'
.\tools\demo\quick-demo.ps1 -Action Start
```

## 2. Thử xuyên suốt

1. Sinh viên chọn **Thủ tục hành chính → Tạo yêu cầu → Mượn phòng học/hội trường**. Đặt giờ bắt đầu đủ số phút cấu hình và chừa thời gian đổi vai trò. Chọn phòng và gửi đơn.
2. CVHT hoặc chủ nhiệm CLB được phân công mở **Thủ tục hành chính → Hộp thư thử**, mở liên kết và xác nhận.
3. PĐT duyệt trong tab **Xét duyệt yêu cầu**. Kiểm tra phòng được ghi vào lịch.
4. Nhân viên vào **Bàn giao phòng**, đối chiếu người nhận, an toàn và thiết bị. Nếu nhận sớm, đợi đến giờ đặt để worker chuyển sang đang sử dụng.
5. Sinh viên mở chi tiết, thử gia hạn hoặc báo sự cố, rồi gửi ảnh. Kiểm tra trạng thái **Chờ kiểm tra trả phòng**.
6. Nhân viên vào **Trả phòng**, mở ảnh, đối chiếu biên bản, lưu kiểm tra và xác nhận tiếp nhận lại. Sinh viên thấy kết quả hoàn tất. Nếu bước nào chưa chuyển, kiểm tra vai trò, giờ dùng phòng và log backend/Camunda của project Demo.

## 3. Dừng

Chạy **một dòng** sau khi thử. Kết quả mong đợi là dịch vụ Demo dừng và hai volume vẫn còn. Nếu lỗi, kiểm tra Docker Desktop và chạy lại từ đúng repository.

```powershell
.\tools\demo\quick-demo.ps1 -Action Stop
```
