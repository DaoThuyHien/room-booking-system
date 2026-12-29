# Công cụ StudentHub

[Trang dự án](../README.md) · [Tài liệu](../docs/README.md) · [Kiểm thử](../tests/README.md)

## Chọn công cụ theo công việc

| Công việc | Công cụ | Hướng dẫn |
| --- | --- | --- |
| Thuyết trình quy trình mượn phòng P1–P4 | [Quick Demo](demo/quick-demo.ps1) | [Chạy thử trên Windows](../docs/deployment/DEMO-MODE.md) |
| Thử bàn giao, gia hạn và xử lý sự cố | [Môi trường QA P3A](demo/p3a-qa.ps1) | [Chuẩn bị dữ liệu QA](../docs/testing/P3A-QA-WINDOWS.md) |
| Minh họa lịch sử trả phòng | [Tạo hồ sơ](demo/p4-history.ps1) · [Cập nhật hồ sơ](demo/p4-history-refinement.ps1) | [Dữ liệu minh họa P4](../docs/testing/DU-LIEU-MINH-HOA-P4.md) |
| Nhập phòng và thời khóa biểu | [academic_import](academic_import/) | [Nhập dữ liệu](../docs/database/NHAP-DU-LIEU.md) |
| Đồng bộ sinh viên, lớp, giảng viên và CLB | [academic_directory](academic_directory/) | [Danh mục học vụ](../docs/database/NHAP-DANH-MUC-HOC-VU.md) |
| Đo hiệu quả đề xuất phòng và thời hạn xử lý | [Best-Fit](benchmark/best_fit.py) · [Dynamic SLA](benchmark/dynamic_sla.py) | [Thực nghiệm](../docs/experiments/EXPERIMENTS-WINDOWS.md) |

## Chạy Quick Demo trên Windows

Mở Docker Desktop, chuyển đến thư mục gốc của dự án trong PowerShell và chạy lệnh sau.

```powershell
.\tools\demo\quick-demo.ps1 -Action Start
```

Khi dịch vụ sẵn sàng, mở [StudentHub Demo](http://localhost:15303) và sử dụng [tài khoản demo](../docs/deployment/TAI-KHOAN-DEMO.md). Quick Demo dùng cơ sở dữ liệu riêng và lưu thư trong OUTBOX. Để dừng mà vẫn giữ dữ liệu, dùng lệnh sau.

```powershell
.\tools\demo\quick-demo.ps1 -Action Stop
```

## Cấu hình và dữ liệu

Tệp [compose.yaml](../compose.yaml) ở thư mục gốc là cấu hình chính. Nếu chạy Compose thủ công, đặt tệp này trước tệp bổ sung và dùng đúng tên project để tách dữ liệu.

| Môi trường | Tệp bổ sung | Project | Cổng web / API mặc định |
| --- | --- | --- | --- |
| Quick Demo | [compose.quick-demo.yaml](demo/compose/compose.quick-demo.yaml) | `studenthub-quick-demo` | 15303 / 18303 |
| QA P3A | [compose.p3a-qa.yaml](demo/compose/compose.p3a-qa.yaml) | `studenthub-p3a-qa-1` | 15203 / 18203 |
| Đại diện lớp và CLB | [compose.representative-demo.yaml](demo/compose/compose.representative-demo.yaml) | `studenthub-2b-demo` | 25174 / 28081 |

- [demo/sql](demo/sql/) chứa các lệnh SQL cho từng kịch bản. Một số lệnh ghi dữ liệu. Kiểm tra đúng project và cơ sở dữ liệu trước khi chạy.
- [tests/fixtures](../tests/fixtures/) chứa dữ liệu mẫu dùng cho các bài kiểm thử. Quick Demo cũng dùng hai tệp phòng và người đại diện khi khởi tạo dữ liệu trống.
- [Ảnh minh họa P4](demo/p4-illustration-evidence.png) được `p4-history.ps1` đọc khi chuẩn bị hồ sơ trình bày.
- Các bài kiểm tra công thức nằm ở [tests/benchmarks](../tests/benchmarks/). Báo cáo và biểu đồ đã công bố nằm ở [docs/experiments](../docs/experiments/).
