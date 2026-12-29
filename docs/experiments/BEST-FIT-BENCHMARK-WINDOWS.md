# Experiment 01 · Đo Best-Fit trên Windows

Công cụ chạy mã `BookingService.rooms` của StudentHub V26/V27 trong một JVM riêng. PostgreSQL của website được đọc trong transaction `REPEATABLE READ READ ONLY` có timeout. Snapshot chỉ chứa trường dùng để tra phòng, khoảng bận của lịch học/lịch mượn, khoảng phủ TKB và trạng thái an toàn liên quan. Tên người, email, MSSV, tiêu đề lịch, nội dung đơn và định danh người xử lý được bỏ khỏi snapshot. ID dùng nối sự cố được đánh lại trong bản trích.

Máy đo dựng PostgreSQL tạm trong mạng Docker nội bộ, trên cùng phiên bản và collation với nguồn. JVM đo trực tiếp service, không khởi động Spring Boot hay worker. Website, Dev Tunnels và Camunda tiếp tục chạy theo cấu hình hiện tại. Công cụ tự dọn container và mạng riêng của phép đo khi kết thúc.

## 1. Chuẩn bị

Dùng PowerShell tại thư mục checkout của nhánh `main`. Cần Docker Desktop ở chế độ Linux containers, Python 3.10+ và Matplotlib. PostgreSQL của Compose `studenthub-p1` phải đang chạy V26 hoặc V27. Phép đo hiện hỗ trợ cấu hình PostgreSQL mặc định của repo, với libc và cùng giá trị LC_COLLATE/LC_CTYPE.

```powershell
$ErrorActionPreference = 'Stop'
$branch = 'main'
if ((git branch --show-current) -ne $branch) { throw 'Sai nhánh.' }
git pull --ff-only origin $branch
if ($LASTEXITCODE -ne 0) { throw 'Cập nhật mã thất bại.' }
docker compose -p studenthub-p1 ps postgres
if ($LASTEXITCODE -ne 0) { throw 'Không thấy PostgreSQL của StudentHub.' }
py -3 -m pip install matplotlib
if ($LASTEXITCODE -ne 0) { throw 'Không cài được Matplotlib.' }
docker build -t studenthub-bestfit:v27 .\backend
if ($LASTEXITCODE -ne 0) { throw 'Build image đo thất bại.' }
```

Tag trên chỉ dùng cho benchmark. Bước build không cần `docker compose up` và không khởi động lại dịch vụ hiện tại.

## 2. Chọn kỳ và chạy phép đo

Chọn 14 ngày nằm hoàn toàn trong một khoảng phủ TKB đã nhập, có ít nhất một lịch học chính thức trong snapshot. Có thể chọn một kỳ lịch đã qua nếu dữ liệu vẫn còn. Báo cáo ghi rõ mốc nghiệp vụ giả lập và số yêu cầu nằm trong vùng đã nhập TKB.

```powershell
docker compose -p studenthub-p1 exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT first_day,last_day FROM academic_timetable_coverage ORDER BY first_day'
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được kỳ TKB.' }
$start = Read-Host 'Ngày đầu kỳ đo (YYYY-MM-DD)'
$out = Join-Path '.data' ('best-fit-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
py -3 .\tools\benchmark\best_fit.py --start-date $start --days 14 --seed 20261202 --requests 1000 --warmup 100 --rounds 3 --out $out
if ($LASTEXITCODE -ne 0) { throw 'Benchmark thất bại. Xem lỗi phía trên.' }
Get-ChildItem $out
```

Mặc định 1.000 yêu cầu một ngày, 100 lượt làm nóng riêng và ba vòng đo. Loại đại diện, số người và ca thời gian do seed quyết định. Mỗi yêu cầu được tra độc lập trên cùng ảnh chụp dữ liệu; lựa chọn trước không giữ chỗ cho lựa chọn sau. Để so sánh các lần đo thời gian, giữ cùng máy, giới hạn tài nguyên Docker, số vòng, image và mức tải nền tương đương.

## 3. Đọc và chạy lại kết quả

Thư mục kết quả có `requests.csv` (mỗi yêu cầu một dòng), `timings.csv` (mỗi yêu cầu và vòng), `summary.csv`, `report.md`, `best-fit.png`, `best-fit.svg` và `snapshot.json`. CSV đạt/không đạt giữ nguyên toàn bộ yêu cầu. Ô trống của chỉ số có mẫu số bằng 0 đọc là N/A. Báo cáo phân biệt thời gian đo service/JDBC với bước chọn phía JVM. Biểu đồ SVG hoặc PNG phù hợp để đưa vào slide.

Chạy lại với cùng seed, số mẫu, image và snapshot đã lưu. Các lựa chọn và số liệu ghế nên trùng khớp; thời gian thực thi thay đổi theo tải máy.

```powershell
$replay = Join-Path '.data' ('best-fit-replay-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
py -3 .\tools\benchmark\best_fit.py --snapshot (Join-Path $out 'snapshot.json') --seed 20261202 --requests 1000 --warmup 100 --rounds 3 --out $replay
if ($LASTEXITCODE -ne 0) { throw 'Chạy lại benchmark thất bại.' }
if ((Get-FileHash (Join-Path $out 'requests.csv')).Hash -ne (Get-FileHash (Join-Path $replay 'requests.csv')).Hash) {
    throw 'Kết quả phân phòng giữa hai lần đo khác nhau.'
}
```

Nếu chạy lại trên máy khác, có thể cần chỉ định `--postgres-image` cho image PostgreSQL cùng phiên bản và collation nếu ID image gốc không có trên máy đó. Giữ snapshot Windows và các tệp xuất trong `.data` để tránh đưa lịch vận hành vào Git.

[Ví dụ QA tổng hợp](best-fit-qa/report.md) dùng để kiểm chứng công cụ. Đưa kết quả từ snapshot Windows vào slide nếu mục tiêu là báo cáo số liệu vận hành thực tế.


Để tái lập fixture đã công bố, dùng `--snapshot .\docs\experiments\best-fit-qa\snapshot.json` cùng `--postgres-image postgres:17-alpine` nếu image đó vẫn là đúng phiên bản 17.12 và collation ghi trong báo cáo. Lệnh `python tests/benchmarks/best_fit_benchmark.py` kiểm tra công thức; chế độ `audit` nhận snapshot và CSV chi tiết của fixture để đối chiếu 1.000 lựa chọn.
