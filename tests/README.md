# Kiểm thử StudentHub

[Trang dự án](../README.md) · [Quy trình nghiệp vụ](../docs/business-process/README.md) · [GitHub Actions](../.github/workflows/ci.yml)

Chọn **quy trình** trong bảng để tìm bài kiểm thử. Mở **GitHub Actions** để xem thứ tự chạy tự động và cách chuẩn bị dữ liệu QA. Các lệnh dưới đây chạy từ thư mục gốc của dự án.

## Tìm bài kiểm thử

| Quy trình | API và dữ liệu | Trình duyệt |
| --- | --- | --- |
| P1 · Đăng ký, xác nhận và xét duyệt | [REST và timer](integration/api_p1.py) · [Hạn xử lý PĐT](integration/pdt_sla_live.py) | [Đăng ký và duyệt](browser/ui_p1.cjs) · [Chọn ngày giờ](browser/booking_picker.cjs) · [Hạn xử lý](browser/p1_dynamic_sla_ui.cjs) |
| P1 · Tìm phòng | [Best-Fit](integration/room_recommendation.py) · [Độ phủ thời khóa biểu](integration/timetable_coverage.py) · [Khởi động lại](integration/booking_sessions_restart.py) | [Lọc và chọn phòng](browser/room_recommendation_ui.cjs) |
| P2 · Nhận và bàn giao | [Bàn giao](integration/p2_workflow.py) | [Kịch bản P2 cũ](browser/p2_browser.cjs) · [Bàn giao và xử lý sự cố](browser/p3a_browser.cjs) |
| P3 · Sử dụng, gia hạn và sự cố | [Sử dụng phòng](integration/p3_workflow.py) | [Thao tác khi sử dụng](browser/p3_browser.cjs) |
| P4 · Trả phòng và hoàn tất | [Trả phòng](integration/p4_workflow.py) | [Ảnh minh chứng và kiểm tra](browser/p4_browser.cjs) |
| P2–P4 · Thời hạn | [Kiểm tra với đồng hồ QA](integration/p234_deadlines.py) | [Cảnh báo và kiểm tra thiết bị](browser/p234_deadlines_browser.cjs) |
| Tài khoản | [Kích hoạt](integration/account_activation.py) · [Phân quyền và hủy đơn](integration/account_workflow.py) | [Đăng nhập](browser/account_login.cjs) · [Hết phiên](browser/session_timeout.cjs) · [Đăng xuất khi xác nhận](browser/confirmation_logout.cjs) |
| Học vụ | [Nhập dữ liệu](integration/academic_import_test.py) · [Danh mục](integration/academic_directory_test.py) · [Đồng bộ](integration/academic_snapshot_test.py) · [Dọn dữ liệu V6](integration/directory_cleanup_v6.py) | [Danh mục demo](browser/demo_directory_ui.cjs) với [dữ liệu 2D](integration/demo_directory.py) |
| Email | [Gửi xác nhận](integration/confirmation_delivery.py) · [Hộp thư](integration/smtp_outbox.py) · [Tài khoản](integration/account_smtp.py) | Dùng [máy chủ SMTP giả lập](integration/smtp_sink.py) trong mạng QA |
| Giao diện | [Hàm dùng chung cho Playwright](browser/support.cjs) | [Màn hình theo vai trò](browser/ui_role_workspaces.cjs) · [Khả năng đọc](browser/ui_readability.cjs) |

Các bài đo [Best-Fit](benchmarks/best_fit_benchmark.py) và [Dynamic SLA](benchmarks/dynamic_sla_benchmark.py) nằm trong [benchmarks](benchmarks/). Xem [hướng dẫn thực nghiệm](../docs/experiments/EXPERIMENTS-WINDOWS.md) để tái lập kết quả. Dynamic SLA cần lịch sử Git chứa cả hai commit V26 và V27.

## Chạy nhanh trên Windows

### 1. Kiểm tra dữ liệu mẫu và công thức

Trong PowerShell, dùng môi trường Python đã cài các [gói nhập dữ liệu](../tools/academic_import/requirements.txt). Khi chưa cấu hình cơ sở dữ liệu QA, các bài học vụ chỉ chạy phần kiểm thử độc lập.

```powershell
py -3 -m pip install -r tools/academic_import/requirements.txt
py -3 tests/integration/academic_import_test.py -v
py -3 tests/integration/academic_directory_test.py -v
py -3 tests/integration/academic_snapshot_test.py -v
py -3 tests/benchmarks/best_fit_benchmark.py
py -3 tests/benchmarks/dynamic_sla_benchmark.py
```

### 2. Kiểm tra P1 với dịch vụ thật

Chỉ nạp [dữ liệu SQL](fixtures/) vào cơ sở dữ liệu QA trống, riêng biệt. Các bài tích hợp có thể tạo đơn, thay đổi lịch hoặc khởi động lại dịch vụ. Dùng [workflow Validate P1](../.github/workflows/ci.yml) làm mẫu thiết lập PostgreSQL và Camunda.

1. Nạp [phòng mẫu](fixtures/p1_fixture.sql) rồi [sinh viên và người đại diện](fixtures/representative_fixture.sql).
2. Chạy kiểm thử API và trình duyệt với thời hạn mặc định. Các ca phê duyệt đầy đủ cần giờ làm việc PĐT.
3. Nạp thêm [phòng thử Best-Fit](fixtures/room_recommendation_fixture.sql) khi chạy [kịch bản đề xuất phòng](../docs/business-process/DE-XUAT-PHONG.md). Chạy timer tăng tốc ở bước riêng sau kiểm thử trình duyệt.

Thiết lập mật khẩu trong cửa sổ PowerShell dùng riêng cho QA. Lệnh sau chỉ áp dụng cho các tài khoản demo tổng hợp đi kèm dự án. Nếu môi trường QA dùng mật khẩu khác, đặt `QA_DEMO_PASSWORD` theo cấu hình của môi trường đó.

```powershell
$env:QA_DEMO_PASSWORD = py -3 -c "import sys; sys.path.insert(0, 'tests/integration'); from api_p1 import PASSWORD; print(PASSWORD)"
```

Chạy với các cổng mặc định sau khi đã chuẩn bị dữ liệu mẫu.

```powershell
py -3 tests/integration/api_p1.py --report test-results/api.json
npm --prefix tests ci
Push-Location tests
try {
    npx playwright install chromium
    npm test
} finally {
    Pop-Location
}
```

`npm test` trong thư mục này chạy giao diện P1. Dùng `npm --prefix tests run test:booking-picker` từ thư mục gốc để chạy riêng bộ chọn ngày giờ khi đã đặt `QA_DEMO_PASSWORD`. Có thể đặt `BROWSER_PATH` nếu cần chỉ định tệp thực thi Chromium. Khi kết thúc phiên QA, đóng PowerShell hoặc chạy `Remove-Item Env:\QA_DEMO_PASSWORD`.

## Phạm vi và dữ liệu riêng

- **Tự động** · Validate P1 chạy kiểm thử backend, frontend, nhập học vụ, REST, SLA, Playwright, Best-Fit và timer. Xem [kiểm thử chính sách thời gian](../docs/testing/KIEM-THU.md).
- **Chạy riêng** · [P2](../docs/business-process/P2-BAN-GIAO.md), [P3](../docs/business-process/P3-SU-DUNG-PHONG.md), [P3A](../docs/testing/P3A-QA-WINDOWS.md) và [P4](../docs/business-process/P4-TRA-PHONG.md) dùng các môi trường và dữ liệu khác nhau. Kiểm tra tham số của từng script trước khi chạy.
- **Theo phiên bản** · [Tài khoản](fixtures/account_fixture.sql) và [độ phủ thời khóa biểu](fixtures/timetable_coverage_fixture.sql) là hai bộ dữ liệu riêng. Kịch bản độ phủ dùng lịch cố định tháng 12/2026 và tháng 1/2027, cần đồng hồ QA phù hợp. Bài trình duyệt P2 cũ còn tham chiếu nhãn “Biên bản bàn giao”, cần đối chiếu giao diện hiện tại trước khi dùng để nghiệm thu.
- **Kết quả** · Lưu báo cáo, ảnh chụp và dữ liệu chạy thử trong `test-results/` hoặc `work/`. Git đã bỏ qua hai thư mục này. Giữ tệp khóa npm để `npm ci` cài đúng phiên bản Playwright.
