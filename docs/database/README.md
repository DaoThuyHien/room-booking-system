# PostgreSQL · Dữ liệu mượn phòng

[Quay về mục lục](../README.md) · [Xem 28 migration Flyway](../../backend/src/main/resources/db/migration/)

## Sơ đồ quan hệ dữ liệu (ERD)

Bản tổng quan chọn 14 bảng và 22 quan hệ để theo dõi một đơn từ lúc đăng ký đến khi trả phòng. Nhấn vào ảnh để xem các cột và phóng to đường nối giữa các bảng.

[![Sơ đồ 14 bảng chính của quy trình mượn phòng P1–P4](ERD-overview.png)](ERD-overview.png)

| Phạm vi | Xem sơ đồ | Mã nguồn chỉnh sửa |
| --- | --- | --- |
| Quy trình P1–P4 · 14 bảng, 72 cột tiêu biểu | [Ảnh tổng quan](ERD-overview.png) | [DBML tổng quan](StudentHub-P1-P4.dbml) |
| PostgreSQL V28 · 59 bảng, 469 cột, 120 khóa ngoại | [PDF đầy đủ](ERD-full.pdf) | [DBML đầy đủ](StudentHub-Full.dbml) |

Để tra một đơn, bắt đầu từ `booking_requests.id`. Một đơn có thể gồm nhiều lượt trong `booking_sessions`. Lượt được đề xuất chưa giữ chỗ trên `room_calendar`. Khi trả phòng, ảnh minh chứng được lưu theo mã lượt và vị trí ảnh trong `room_use_return_photos`.

Khi cập nhật cấu trúc dữ liệu, đối chiếu với migration Flyway, chỉnh tệp DBML tương ứng rồi xuất lại ảnh hoặc PDF. Giữ nguyên tên tệp để các liên kết trên trang này tiếp tục hoạt động.

**Nhập dữ liệu** · [Danh mục học vụ](NHAP-DANH-MUC-HOC-VU.md) · [Dữ liệu học kỳ](NHAP-DU-LIEU.md)

<details>
<summary>Xem nhanh quan hệ giữa đơn, lượt mượn, bàn giao và trả phòng</summary>

```mermaid
erDiagram
    direction TB
    booking_requests ||--o{ booking_approvals : request_id
    booking_requests ||--o{ booking_sessions : request_id
    booking_sessions ||--o| booking_handovers : session_id
    booking_handovers ||--o| handover_records : session_id
    booking_sessions ||--o| room_use_sessions : session_id
    room_use_sessions ||--o{ room_use_incidents : session_id
    room_use_sessions ||--o| room_use_returns : session_id
    room_use_returns ||--o| room_return_inspections : session_id
```

- `||` biểu thị đúng một bản ghi, `o|` từ 0 đến 1 và `o{` từ 0 đến nhiều.

</details>

## Bảng được tạo theo từng migration

Danh mục tổng hợp 59 bảng ứng dụng từ V1 đến V28. Bảng dưới đây chỉ liệt kê các phiên bản tạo bảng mới. Những phiên bản còn lại vẫn cần thiết để cập nhật cấu trúc, dữ liệu, hàm và ràng buộc. Không tính bảng nội bộ do Flyway hoặc Camunda quản lý.

| Lần tạo | Tên bảng |
| --- | --- |
| [V1](../../backend/src/main/resources/db/migration/V1__p1_schema.sql) | `users`, `auth_sessions`, `organizations`, `organization_members`, `rooms`, `booking_requests`, `booking_approvals`, `room_calendar`, `confirmation_tokens`, `email_outbox`, `booking_audit`, `notifications`, `timetable_conflicts` |
| [V2](../../backend/src/main/resources/db/migration/V2__workflow_dispatch.sql) | `workflow_commands`, `workflow_starts`, `workflow_job_effects` |
| [V4](../../backend/src/main/resources/db/migration/V4__working_time_policy.sql) | `business_holidays`, `pdt_sla_dispatch` |
| [V6](../../backend/src/main/resources/db/migration/V6__academic_catalogue.sql) | `academic_term`, `academic_source_rows`, `academic_occurrences`, `academic_occurrence_sources` |
| [V8](../../backend/src/main/resources/db/migration/V8__daily_booking_sessions.sql) | `booking_sessions` |
| [V10](../../backend/src/main/resources/db/migration/V10__academic_directory.sql) | `academic_faculties`, `academic_majors`, `academic_classes`, `academic_students`, `academic_teachers`, `academic_class_advisors` |
| [V11](../../backend/src/main/resources/db/migration/V11__directory_scope_and_clubs.sql) | `academic_student_accounts`, `academic_clubs` |
| [V12](../../backend/src/main/resources/db/migration/V12__booking_representatives.sql) | `booking_representatives` |
| [V15](../../backend/src/main/resources/db/migration/V15__room_handover.sql) | `booking_handovers`, `handover_records`, `handover_authorizations`, `handover_events`, `handover_incidents`, `handover_prior_checks`, `handover_daily_access` |
| [V17](../../backend/src/main/resources/db/migration/V17__room_use.sql) | `room_use_sessions`, `room_use_incidents`, `room_use_safety_holds`, `room_use_affected_bookings`, `room_use_transfers`, `room_use_returns`, `room_use_events` |
| [V19](../../backend/src/main/resources/db/migration/V19__room_use_return_photos.sql) | `room_use_return_photos` |
| [V20](../../backend/src/main/resources/db/migration/V20__room_returns.sql) | `room_return_inspections`, `room_return_workflows`, `room_return_operations`, `room_return_safety_blocks`, `room_return_affected_bookings`, `booking_request_completions` |
| [V21](../../backend/src/main/resources/db/migration/V21__room_equipment.sql) | `equipment_types`, `room_equipment`, `room_equipment_history` |
| [V24](../../backend/src/main/resources/db/migration/V24__operator_sessions_and_controls.sql) | `operator_room_locks`, `booking_session_cancellations` |
| [V25](../../backend/src/main/resources/db/migration/V25__directory_accounts_and_student_cancellation.sql) | `academic_teacher_accounts` |

## Lưu ý khi đọc thiết kế cũ

Bản thiết kế MySQL ban đầu có 14 bảng. Sơ đồ tổng quan ở đầu trang cũng có 14 bảng nhưng được chọn từ PostgreSQL V28. Trong bản PostgreSQL, tra cứu thiết bị qua `equipment_types`, `room_equipment` và `room_equipment_history`. Muốn xem trạng thái thực tế của một bảng, đọc cả các migration sửa đổi sau lần tạo bảng. Không chạy SQL mẫu của bản MySQL cũ trên cơ sở dữ liệu dự án.
