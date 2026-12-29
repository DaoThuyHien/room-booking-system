# Nhập danh mục phòng và thời khóa biểu P1 trên Windows

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](../business-process/README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Cần Docker Desktop chạy Linux containers, Git và Python 3.10 trở lên có lệnh `py`. Chạy PowerShell từ thư mục repository.

## Lấy mã và mở hệ thống

Trong bản sao dự án hiện có, lưu thay đổi cục bộ rồi cập nhật nhánh `main` trước khi khởi động.

```powershell
git fetch origin
git switch main
if ($LASTEXITCODE -ne 0) { throw "Không chuyển được sang main." }
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Không cập nhật được main." }
docker compose up -d --build
docker compose ps
Invoke-RestMethod http://localhost:8080/actuator/health
```

Đợi backend báo `UP` để Flyway hoàn thành. Compose dùng lại volumes của dự án. Mở <http://localhost:5173>.

## Nhập hai tệp

Tạo thư mục sau rồi chép hai tệp gốc vào đó bằng File Explorer. Thư mục này nằm trong `.gitignore`.

```powershell
New-Item -ItemType Directory -Force .data | Out-Null
py -3 -m venv .data\venv
.data\venv\Scripts\python.exe -m pip install -r tools\academic_import\requirements.txt
```

Có thể sao lưu PostgreSQL trước khi nhập. Lấy tệp nhị phân bằng `docker compose cp` để dùng được với cả Windows PowerShell 5.

```powershell
$backup = "before-academic-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$backup"
docker compose cp "postgres:/tmp/$backup" ".data/$backup"
```

Đọc thử và xem số dòng cùng danh sách cần đối chiếu. Lệnh mặc định chỉ đọc tệp nguồn.

```powershell
$inputs = @('--rooms', '.data\studenthub_rooms_final.csv', '--timetable', '.data\TKB HKI Cập nhật 20.08.2026.xlsx')
.data\venv\Scripts\python.exe tools\academic_import\import_data.py @inputs
Get-Content -Raw -Encoding UTF8 .data\import-preview.json | ConvertFrom-Json | Select-Object rooms, source_rows, classifications, dated_intervals
```

Để **cập nhật lịch trên database hiện có**, giữ nguyên hai tệp trong `.data` và chạy lệnh sau. Lệnh cũng dùng được ở lần cài đầu. Công cụ đọc lại nguồn, áp dụng cấu hình học kỳ và đối chiếu các khoảng chiếm dụng theo phòng, ngày và giờ trong một giao dịch.

```powershell
.data\venv\Scripts\python.exe tools\academic_import\import_data.py @inputs --apply
$result = Get-Content -Raw -Encoding UTF8 .data\import-result.json | ConvertFrom-Json
$result.database
```

Với CSV 105 địa điểm và bản Excel ngày 20/08, kết quả dự kiến là 21.376 khoảng chiếm dụng và 21.472 liên kết dòng nguồn. `--catalog-only` chỉ dùng cho lần cập nhật riêng danh mục phòng. Muốn sinh lại lịch khi đổi số tuần, ngày nghỉ hoặc ngày học bù, dùng `--apply` với cấu hình cập nhật.

## Phạm vi học kỳ và quyền mượn

`tools/academic_import/term.json` đặt `total_weeks=16`, `weeks_provisional=true` cho bản demo. Đây là cấu hình đã dùng để sinh dữ liệu hiện có từ 07/09 đến hết 27/12/2026. Trường `coverage_weeks=15` xác định độ phủ được báo cho người mượn, từ 07/09 đến hết 20/12/2026. Cấu hình lưu giả định tuần 1 bắt đầu thứ Hai 07/09/2026. Ba ngày thứ Ba của tuần 12, 13, 14 lần lượt là 24/11, 01/12 và 08/12. Ghi chú tuần hữu hạn sinh lịch cho chính các tuần đó. Quy tắc `FROM` và `ALL` tiếp tục ở dạng tuần khi `total_weeks` là `null`. Các ghi chú hành chính được giữ kèm dòng nguồn. Ca đôi chiếm trọn khoảng giữa hai ca. Mốc giờ sử dụng múi giờ Việt Nam.

Để dùng cấu hình đã được nhà trường xác nhận, sao chép `term.json` sang `.data\term.json`, sửa bản sao rồi thêm `--config .data\term.json` khi đọc thử và khi nhập. Các trường cấu hình có ý nghĩa sau.

| Trường | Dữ liệu cần cung cấp |
| --- | --- |
| `week_one_monday`, `total_weeks` | Ngày thứ Hai của tuần 1 và số tuần áp dụng. Khoảng tuần hữu hạn vượt số tuần cấu hình sẽ báo lỗi để đối chiếu. |
| `holidays` | Danh sách ngày nghỉ học dạng `YYYY-MM-DD`. Lịch nghỉ xét duyệt PĐT được quản lý riêng. |
| `teaching_day_overrides` | Ánh xạ ngày thực học đến ngày có lịch được học thay. Để chuyển hẳn một buổi học, thêm ngày gốc vào `holidays`. |
| `coverage_weeks` | Số tuần đã xác nhận có độ phủ lịch, dùng để hiển thị thông tin. Khi bỏ trống, dùng `total_weeks`. |
| `bookable_rooms` | Danh sách quyền mượn bổ sung ngoài A/B khi nhập đầy đủ. Danh mục mới có 34 phòng học tòa A và 49 phòng học tòa B được phép mượn. Hai phòng chờ giảng 104-A và 106-B bị loại trừ. Phòng mới chưa xuất hiện trong Excel có thể được tra cứu theo dữ liệu hiện có. |
| `verified_timetable_rooms`, `verified_workbook_sha256` | Các phòng đã được kiểm tra đủ lịch trong học kỳ và SHA-256 của bản Excel đã kiểm tra. Có thể lấy SHA từ báo cáo đọc thử. Khi xác minh, đối chiếu cả dòng chưa có giảng đường và tên ghép có thể liên quan đến phòng. Nếu phát hiện một buổi còn thiếu, cập nhật nguồn trước khi xác nhận. |

Trong bản demo, danh sách xác minh bao gồm 83 phòng học A/B và gắn với đúng SHA-256 của Excel đã đối chiếu. Chín phòng bổ sung có lịch học rỗng. Mọi khoảng đã ghi nhận bị chiếm dụng, kể cả các lớp cùng khai một khoảng, đều chặn đăng ký trong khung giờ và khoảng đệm. Ngoài phạm vi học kỳ, hệ thống tiếp tục báo chưa xác minh lịch.

Phòng ghép giữ nguyên một mục danh mục, chờ xác minh ánh xạ. Dòng chưa biết ca, thứ hoặc quy tắc tuần của một phòng phải được xử lý trước khi xác nhận lịch phòng đó đầy đủ. Phòng đủ sức chứa được chọn khi có quyền mượn, trạng thái vận hành cho phép và không trùng lịch đã ghi nhận sau khi tính đệm 15 phút. Độ phủ của lịch được báo riêng. API tra cứu, thao tác gửi/sửa và worker chốt lịch dùng cùng điều kiện. Thông tin tầng và tòa nhà chưa được cung cấp được giữ trống.


### Rà soát tuần 16 của bộ dữ liệu hiện có

Đối chiếu PostgreSQL ghi nhận **1.345 khoảng** từ 21–26/12/2026. Có 1.321 khoảng chỉ đến từ quy tắc `ALL`, 22 khoảng chỉ đến từ `FROM`, và 2 khoảng có cả `ALL` lẫn hai dòng Excel `Sheet1!598` và `Sheet1!600` ghi “Học từ tuần 10-16”. Flyway V9 chỉ cập nhật metadata độ phủ của bản Excel đã biết. Các khoảng đã lưu tiếp tục tham gia kiểm tra xung đột, gồm cả tuần 16.

Đề xuất hiệu chỉnh sau khi PĐT đối chiếu nguồn: xác nhận hai dòng ghi rõ tuần 16, sau đó dùng bản Excel đã xác nhận để lập bản xem trước các khoảng cần giữ hoặc rút. Chỉ cập nhật lịch sau khi đối chiếu các đơn đã duyệt bị ảnh hưởng. Với một bản nhập mới, mục `database.legacy_calendar_overlaps` trong `.data/import-result.json` ghi ID khoảng lịch học, dòng lịch mượn và đơn để PĐT kiểm tra. Các đơn đã duyệt và lịch mượn tiếp tục giữ nguyên.

## Đối chiếu dữ liệu

| Nơi kiểm tra | Nội dung |
| --- | --- |
| `GET /api/rooms` | Danh mục đang sử dụng, mã phòng, tòa, tầng, sức chứa. Thêm tham số P1 hiện có để kiểm tra tính khả dụng theo thời gian. |
| `GET /api/rooms/{id}/weekly-timetable` | Quy tắc tuần, lớp/nhóm, ghi chú, sheet và số dòng Excel cho phòng. |
| `GET /api/calendar?roomId={id}` | Lịch đã có ngày giờ. `sourceType=OFFICIAL_TIMETABLE` là lịch từ Excel. `BOOKING` là lịch mượn. Dùng `active` để lấy các khoảng đang chiếm dụng. |
| `academic_source_rows`, `academic_occurrence_sources` | Đối chiếu ô nguồn cục bộ với từng buổi học. Mỗi khoảng phòng–ngày–giờ chỉ có một lần chiếm dụng dù nhiều dòng cùng đóng góp. |
| `.data/import-result.json` | Dòng thiếu thông tin, bản sao chính xác, các cặp lớp có khả năng chồng lịch, ca/tuần, số lịch đã tạo và danh sách ID lịch phát sinh xung đột. |

Các API trên yêu cầu phiên demo đã đăng nhập. Tại **Thủ tục hành chính → Tạo yêu cầu → Mượn phòng học/hội trường**, tra cứu thời gian để xem phòng, sức chứa và lý do chưa khả dụng. Dashboard học tập tiếp tục dùng dữ liệu minh họa riêng.

## Tính toàn vẹn và khôi phục

Công cụ kiểm tra tiêu đề và ô gộp của mọi sheet có dữ liệu. Tiêu đề ngang chỉ mô tả nhóm, ô gộp dọc một cột dùng giá trị đúng trong vùng gộp. Những dòng còn trống giữ nguyên. Bản sao chính xác được ghi số dòng gốc, các nhóm hoặc giảng viên cùng tham gia vẫn giữ từng dòng nguồn.

Việc nhập chạy trong một giao dịch PostgreSQL cùng khóa với các thao tác P1. Lỗi dữ liệu, khóa ngoại hoặc lỗi kết nối trước khi commit sẽ rollback giao dịch. Khi chạy lại, phòng cùng mã và khoảng chiếm dụng cùng phòng–ngày–giờ giữ nguyên ID. Danh mục cũ giữ ID cho các đơn đã tham chiếu. Hai chuỗi lịch do DemoSeeder tạo trước đây chuyển sang không hoạt động. Đơn, quyết định, lịch mượn và lịch sử vẫn sử dụng khóa gốc. Lịch nhập trùng một lịch đã phát sinh được liệt kê trong báo cáo để đối chiếu. Khởi động lại Docker sử dụng lại dữ liệu trong volumes.

Nếu một bản nguồn đã nhập thành công nhưng có sai sót, nhập lại bộ tệp và cấu hình đúng. Khi cần đối chiếu với bản sao lưu, có thể phục hồi tệp dump vào **một database riêng** để giữ các giao dịch P1 phát sinh sau thời điểm sao lưu.
