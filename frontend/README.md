# Frontend StudentHub

[Trang dự án](../README.md) · [Backend](../backend/README.md) · [Ảnh giao diện](../docs/studenthub-ui/README.md) · [Kiểm thử](../tests/README.md)

Ứng dụng React khởi động tại [main.jsx](src/main.jsx). [App.jsx](src/App.jsx) quản lý phiên và chọn màn hình theo vai trò. Trang chủ sinh viên dùng [Overview](src/pages/Overview.jsx) và [dữ liệu học tập minh họa](src/components/dashboard/sampleAcademics.js). Các vai trò khác dùng [RoleDashboard](src/pages/RoleDashboard.jsx).

## Tìm màn hình theo nghiệp vụ

| Quy trình | Màn hình và thành phần chính |
| --- | --- |
| P1 · Đăng ký và xét duyệt | [Tạo đơn](src/pages/CreateRequest.jsx) · [Danh sách](src/pages/Requests.jsx) · [Chi tiết](src/pages/RequestDetail.jsx) · [Chọn phòng](src/components/RoomList.jsx) |
| P2 · Nhận và bàn giao | [Bàn giao](src/pages/HandoverPage.jsx) · [Bảng thiết bị](src/components/HandoverEquipmentTable.jsx) |
| P3 · Sử dụng và sự cố | [Sử dụng phòng](src/pages/RoomUsePanel.jsx) · [Lịch phòng](src/pages/StaffRoomSchedule.jsx) |
| P4 · Trả phòng | [Gửi ảnh](src/pages/ReturnUpload.jsx) · [Kiểm tra trả phòng](src/pages/ReturnsPage.jsx) · [Xem ảnh](src/components/EvidenceZoom.jsx) |

## Quy ước mã nguồn

- [pages](src/pages/) chứa màn hình chính và các phần riêng của từng quy trình. [components](src/components/) chứa thành phần giao diện dùng lại.
- [lib](src/lib/) chứa [REST client](src/lib/api.js), hàm xử lý thời gian, lịch mượn và trạng thái.
- [styles](src/styles/) chứa CSS toàn ứng dụng. Giữ thứ tự nạp trong `main.jsx` để các quy tắc ghi đè hoạt động đúng. CSS dành riêng cho từng thành phần nằm cạnh tệp JSX tương ứng.

## Chạy trên máy cá nhân

Mở PowerShell trong thư mục `frontend` với Node.js 22. Vite chuyển các yêu cầu `/api` tới backend trên cổng 8080 theo [vite.config.js](vite.config.js).

```powershell
npm ci
npm test
npm run build
npm run dev
```

Lệnh `npm test` chạy [kiểm thử JavaScript](tests/). Dùng [bộ kiểm thử trình duyệt](../tests/browser/) để kiểm tra luồng thao tác với Playwright.
