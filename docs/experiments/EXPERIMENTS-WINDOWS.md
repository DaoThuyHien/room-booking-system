# Đo Best-Fit và Dynamic SLA trên Windows

> Bản công khai không chứa lịch sử Git của nhóm. Các bước Dynamic SLA dùng `git show` cần hai commit gốc V26 và V27. Có thể xem [kết quả mô phỏng](dynamic-sla/report.md) trực tiếp tại đây.

Hai phép đo dùng seed `20261202` và 1.000 đầu vào ghép cặp mỗi phép. Chạy trong checkout của `DaoThuyHien/room-booking-system`, với Docker Desktop ở chế độ Linux containers và Python 3.10 trở lên. Các service của dự án `studenthub-p1` cứ chạy theo cấu hình hiện tại.

## Chạy cả hai phép đo

> [Công cụ Best-Fit](../../tools/benchmark/best_fit.py) chỉ nhận snapshot Flyway V26 hoặc V27. Nếu đang dùng V28, xem [kết quả V27](best-fit-v27-qa/report.md) hoặc dùng bộ dữ liệu thử riêng đúng phiên bản. Giữ nguyên cơ sở dữ liệu chính.

Dùng một cửa sổ PowerShell. Chọn ngày đầu sao cho **cả 14 ngày** nằm trong một khoảng thời khóa biểu đã nhập. Lệnh Best-Fit kiểm tra điều kiện này và yêu cầu snapshot có ít nhất một lịch học chính thức trong kỳ.

```powershell
$ErrorActionPreference = 'Stop'
$branch = 'main'
if ((git branch --show-current) -ne $branch) { throw 'Hãy mở đúng nhánh StudentHub.' }
git pull --ff-only origin $branch
if ($LASTEXITCODE -ne 0) { throw 'Cập nhật mã thất bại.' }

py -3 -m pip install matplotlib
if ($LASTEXITCODE -ne 0) { throw 'Cài Matplotlib thất bại.' }
docker compose -p studenthub-p1 exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'BEGIN READ ONLY; SELECT first_day,last_day FROM academic_timetable_coverage ORDER BY first_day; ROLLBACK;'
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được khoảng thời khóa biểu.' }
$start = (Read-Host 'Ngày đầu của kỳ 14 ngày (YYYY-MM-DD)').Trim()
$out = Join-Path '.data' ('experiments-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))

docker build -t studenthub-bestfit:v27 .\backend
if ($LASTEXITCODE -ne 0) { throw 'Build image benchmark thất bại.' }
py -3 .\tools\benchmark\best_fit.py --start-date $start --days 14 --seed 20261202 --requests 1000 --warmup 100 --rounds 3 --out (Join-Path $out 'best-fit')
if ($LASTEXITCODE -ne 0) { throw 'Best-Fit thất bại. Xem lỗi phía trên.' }
py -3 .\tools\benchmark\dynamic_sla.py --seed 20261202 --requests 1000 --out (Join-Path $out 'dynamic-sla')
if ($LASTEXITCODE -ne 0) { throw 'Dynamic SLA thất bại. Xem lỗi phía trên.' }
Get-ChildItem $out -Recurse
```

- **Best-Fit** đọc các trường cần thiết của phòng, các khoảng bận và trạng thái an toàn qua transaction PostgreSQL `REPEATABLE READ READ ONLY`. Snapshot không có tên người, MSSV, email, mục đích đơn, tên học phần hay định danh người xử lý. Benchmark chạy `BookingService.rooms` trong JVM và PostgreSQL tạm cô lập. First-Fit là baseline cố định theo tầng, tòa, mã phòng và ID để đối chiếu. Giữ các kết quả từ Windows trong `.data`, gồm cả file `snapshot.json`.
- **Dynamic SLA** dùng mô hình ghép cặp từ hai commit cố định, ghi mã băm của mã nguồn đối chiếu và không cần kết nối database hay Camunda. Đọc phương pháp và giới hạn trong báo cáo. Kết quả về hồ sơ được xét duyệt là kết quả mô phỏng, tính trên cả 1.000 tình huống.

## Chọn số liệu đưa lên slide

Mỗi thư mục có `requests.csv`, `summary.csv`, `report.md` và biểu đồ PNG/SVG. Best-Fit có thêm `snapshot.json` và `timings.csv`. Dùng hai hình SVG đặt cạnh nhau trên slide 16:9, giữ tỷ lệ khung hình và chú thích nguồn. Với Best-Fit ghi phần trăm ghế dư giảm trên tập cùng tìm được phòng. Với Dynamic SLA ghi số hồ sơ còn dưới 30 phút trên số đã chuyển cho từng phiên bản, kèm số được xét duyệt trên toàn mẫu và trường hợp bị chặn trước PĐT. Không suy ra mức cải thiện vận hành từ fixture QA.

[Best-Fit trên fixture tổng hợp dùng schema V27](best-fit-v27-qa/report.md) và [kết quả mô phỏng Dynamic SLA](dynamic-sla/report.md).

## Tái lập và kiểm chứng

Dùng lại cùng snapshot, seed và số vòng để so `requests.csv` của Best-Fit. Thời gian đo có thể đổi theo tải máy. Với Dynamic SLA, cùng seed và số mẫu cho cùng CSV kết quả. Chạy `py -3 tests/benchmarks/best_fit_benchmark.py` và `py -3 tests/benchmarks/dynamic_sla_benchmark.py` để kiểm tra công thức. Lệnh `py -3 tests/benchmarks/dynamic_sla_benchmark.py java --java-home <JDK-25>` biên dịch riêng `BusinessCalendar.java` từ hai commit và so các mốc với cả 1.000 kịch bản. Bước này kiểm chứng lịch làm việc của mô hình; các bước đăng ký, email, chuyển hồ sơ và xét duyệt vẫn là mô phỏng quy tắc.

QA đã chạy trích xuất đọc trên PostgreSQL Flyway V27, chạy `BookingService.rooms` qua JVM, và đối chiếu cả hai lựa chọn phòng với bộ kiểm tra độc lập trên fixture đủ 14 ngày. Phiên QA đọc trực tiếp có khoảng lịch học mẫu nhưng thiếu metadata khoảng phủ TKB. Kết quả trình bày trong thư mục fixture dùng dữ liệu phòng và lịch tổng hợp để kiểm tra khả năng tái lập.
