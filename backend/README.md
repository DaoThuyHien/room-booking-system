# Backend StudentHub

[Trang dự án](../README.md) · [Giao diện](../frontend/README.md) · [Cơ sở dữ liệu](../docs/database/README.md) · [Kiểm thử](../tests/README.md)

Ứng dụng [Spring Boot](src/main/java/vn/edu/uet/booking/BookingApplication.java) cung cấp REST API, lưu dữ liệu trong PostgreSQL và điều phối quy trình qua Camunda. Để theo dõi một thao tác, mở controller nhận yêu cầu, sau đó xem service xử lý nghiệp vụ và sơ đồ BPMN tương ứng.

## Tra cứu theo quy trình

| Quy trình | Điểm vào REST | Nghiệp vụ | Quy trình thực thi |
| --- | --- | --- | --- |
| P1 · Đăng ký và xét duyệt | [ApiController](src/main/java/vn/edu/uet/booking/ApiController.java) | [BookingService](src/main/java/vn/edu/uet/booking/BookingService.java) | [BPMN P1](src/main/resources/bpmn/studenthub-p1.bpmn) · [Hạn xử lý PĐT](src/main/resources/bpmn/pdt-sla.bpmn) |
| P2 · Bàn giao | [HandoverController](src/main/java/vn/edu/uet/booking/HandoverController.java) | [HandoverService](src/main/java/vn/edu/uet/booking/HandoverService.java) | [BPMN P2](src/main/resources/bpmn/studenthub-p2.bpmn) |
| P3 · Sử dụng và sự cố | [RoomUseController](src/main/java/vn/edu/uet/booking/RoomUseController.java) | [RoomUseService](src/main/java/vn/edu/uet/booking/RoomUseService.java) | [BPMN P3](src/main/resources/bpmn/studenthub-p3.bpmn) |
| P4 · Trả phòng | [RoomReturnController](src/main/java/vn/edu/uet/booking/RoomReturnController.java) | [RoomReturnService](src/main/java/vn/edu/uet/booking/RoomReturnService.java) | [BPMN P4](src/main/resources/bpmn/studenthub-p4.bpmn) |

## Thành phần dùng chung

- [BookingRules](src/main/java/vn/edu/uet/booking/BookingRules.java) kiểm tra điều kiện đăng ký. [BusinessCalendar](src/main/java/vn/edu/uet/booking/BusinessCalendar.java) tính thời gian làm việc.
- [workflow](src/main/java/vn/edu/uet/booking/workflow/) kết nối các tác vụ BPMN với Java. [mail](src/main/java/vn/edu/uet/booking/mail/) xử lý nội dung và gửi thư.
- [Flyway](src/main/resources/db/migration/) quản lý lịch sử thay đổi cơ sở dữ liệu. Khi thay đổi lược đồ đã triển khai, thêm migration mới để giữ lịch sử nâng cấp.
- [BestFitExperiment](src/main/java/vn/edu/uet/booking/BestFitExperiment.java), [DirectoryAccountTool](src/main/java/vn/edu/uet/booking/DirectoryAccountTool.java) và [DirectoryActivationTool](src/main/java/vn/edu/uet/booking/DirectoryActivationTool.java) được gọi từ công cụ dòng lệnh. Khi đổi package, kiểm tra cả [tools](../tools/README.md) và [các bài tích hợp](../tests/integration/).

## Kiểm tra backend

Từ thư mục `backend`, dùng JDK 25 và Maven 3.9. Mở Docker cho các bài kiểm thử dùng Testcontainers.

```powershell
mvn -B verify
```

Xem [bộ kiểm thử Java](src/test/java/vn/edu/uet/booking/) và [cấu hình ứng dụng](src/main/resources/application.yml). Hướng dẫn chạy toàn hệ thống nằm trong [README chính](../README.md).
