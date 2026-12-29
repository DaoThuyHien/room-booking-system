# StudentHub · Hướng dẫn đọc tài liệu

StudentHub là đồ án mô phỏng dịch vụ mượn phòng học và hội trường tại UET. Bản đối chiếu dùng PostgreSQL đến Flyway V28.

| Bạn muốn tìm hiểu gì? | Bắt đầu từ đâu? |
| --- | --- |
| Quy trình thủ công và quy trình đề xuất | [Service Blueprint AS-IS và TO-BE](business-process/README.md) |
| Đăng ký, chọn phòng và xét duyệt | [Đề xuất phòng](business-process/DE-XUAT-PHONG.md) · [Dynamic SLA V27](business-process/FINAL-P1-DYNAMIC-SLA-WINDOWS.md) |
| Bàn giao, sử dụng và trả phòng | [Các mốc thời gian P2–P4 theo V28](business-process/P234-DEADLINES-WINDOWS.md) |
| Mô hình quy trình thực thi | [BPMN trong backend](../backend/src/main/resources/bpmn/) |
| Quan hệ giữa các bảng PostgreSQL | [ERD tổng quan, bản đầy đủ và mã DBML](database/README.md) |
| Chạy thử trên Windows | [Demo P1–P4 với dữ liệu mẫu](deployment/DEMO-MODE.md) |
| Kiểm tra kết quả | [Kiểm thử P1–P4](../tests/README.md) · [Cách chạy thực nghiệm](experiments/EXPERIMENTS-WINDOWS.md) |

## Cách đọc số liệu

- [Best-Fit V27 trên QA](experiments/best-fit-v27-qa/report.md) dùng 8 phòng thử nghiệm. Kết quả 816/1.000 yêu cầu tìm được phòng thuộc lần chạy này. Báo cáo môn học dùng 109 phòng và ghi nhận 720/1.000 yêu cầu. Cần dùng đúng bộ dữ liệu khi tái hiện từng kết quả.
- [Dynamic SLA](experiments/dynamic-sla/report.md) so sánh 1.000 kịch bản ghép cặp. Tỷ lệ duyệt thành công trong mô phỏng tăng từ 21,5% lên 37%, tương ứng 15,5 điểm phần trăm.

## Tra cứu theo thư mục

| Thư mục | Nội dung |
| --- | --- |
| [business-process](business-process/) | Bản thiết kế dịch vụ và quy tắc nghiệp vụ P1–P4 |
| [architecture](architecture/) | Camunda, Zeebe và cách điều phối quy trình |
| [database](database/) | Sơ đồ PostgreSQL, mã DBML, danh mục bảng và hướng dẫn nhập dữ liệu |
| [deployment](deployment/) | Môi trường demo, tài khoản, email và cấu hình |
| [testing](testing/) | Các kịch bản và ghi nhận kiểm thử theo từng phiên bản |
| [experiments](experiments/) | Kịch bản và kết quả Best-Fit, Dynamic SLA |
| [studenthub-ui](studenthub-ui/) | Giao diện, bộ chọn ngày giờ và ảnh minh họa |
| [archive](archive/) | Tài liệu bàn giao, bản thiết kế BPMN và ghi chú phát triển cũ |

Giữ nguyên hai thư mục [images](images/) và [screenshots](screenshots/) để các hướng dẫn dùng chung ảnh. Các lệnh trong tài liệu lịch sử có thể chuyển sang phiên bản cũ. Khi chạy bản V28, bắt đầu bằng hướng dẫn Quick Demo ở đầu trang.
