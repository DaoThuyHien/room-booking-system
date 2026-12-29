# Danh mục học vụ StudentHub

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](../business-process/README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Dùng backend phiên bản Flyway V13 trở lên khi chạy các lệnh import trong tài liệu này. Các truy vấn đối chiếu lọc `is_demo` để đếm danh mục nhập từ nguồn. [Thiết lập bộ hồ sơ demo riêng](../deployment/TAI-KHOAN-DEMO.md)

## Tác vụ 2A · cập nhật riêng sinh viên v5 và câu lạc bộ

Dùng phần này trên máy đã nhập danh mục V10. Hai lần đồng bộ độc lập chỉ cần `students_final_v5.csv` hoặc `clubs.csv` trong `.data/studenthub_academic_data_v2`. Giữ các CSV và bản sao lưu tại máy quản trị. Phần [Nhập bộ học vụ v2 ban đầu](#nhập-bộ-học-vụ-v2-ban-đầu) dành cho lần thiết lập V10. Sau khi đã áp dụng v5, công cụ nhập toàn bộ v2 sẽ từ chối ghi để bảo vệ danh mục mới.

### Sao lưu, cập nhật và chạy trên Windows

Mở PowerShell tại thư mục repo đang dùng, với Docker Desktop chạy Linux containers và Python 3.10 trở lên. Giữ nguyên thư mục, cấu hình Compose và tên project đang gắn với volume PostgreSQL hiện tại.

```powershell
git status --short --branch
git switch main
if ($LASTEXITCODE -ne 0) { throw "Không chuyển được nhánh" }

docker compose up -d --wait postgres
if ($LASTEXITCODE -ne 0) { throw "PostgreSQL chưa sẵn sàng" }
$stamp = Get-Date -Format yyyyMMdd-HHmmss
$dump = "studenthub-before-2a-$stamp.dump"
New-Item -ItemType Directory -Force .data | Out-Null
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw "Sao lưu thất bại" }
docker compose exec -T postgres pg_restore --list "/tmp/$dump" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không đọc được mục lục bản sao lưu" }
docker compose cp "postgres:/tmp/$dump" ".data/$dump"
if ($LASTEXITCODE -ne 0) { throw "Chưa sao chép được bản sao lưu về Windows" }

git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Không cập nhật được code" }
git log -1 --oneline
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { throw "Build hoặc khởi động thất bại" }
docker compose logs --tail 80 backend
Invoke-RestMethod http://localhost:8080/actuator/health
docker compose exec -T postgres psql -U studenthub -d studenthub -c "SELECT version, success FROM flyway_schema_history WHERE version='11'"
```

Chờ backend báo `UP` và migration `11` có `success=t`. Website demo ở `http://localhost:5173`.

### Đối chiếu và áp dụng

Dry-run 2A đọc cả CSV và PostgreSQL trong một giao dịch rồi rollback. Apply kiểm tra lại trong giao dịch có khóa để các thay đổi danh mục đồng thời không làm sai kết quả. Báo cáo dùng số liệu tổng hợp và số dòng lỗi. Khi có lỗi dữ liệu, hãy sửa nguồn hoặc liên kết lớp/GVCN rồi chạy lại.

```powershell
$data = ".data/studenthub_academic_data_v2"
$sync = "tools/academic_directory/sync_snapshot.py"
py -3 $sync students --data-dir $data --dry-run
if ($LASTEXITCODE -ne 0) { throw "Kiểm tra CSV sinh viên và các liên kết chưa hợp lệ" }
py -3 $sync clubs --data-dir $data --dry-run
if ($LASTEXITCODE -ne 0) { throw "Kiểm tra mã, tên và số lượng CLB" }
```

Kiểm tra `valid`, `expected_delta`, `issues` và các số đếm trước khi ghi. Công cụ đối chiếu tiền tố MSSV 23/24/25/26 với K68/K69/K70/K71, mã lớp và khóa đã lưu ở bảng lớp. Giữ MSSV dạng chuỗi. Tên và email GVCN được kiểm tra qua phân công của lớp đúng năm 2026–2027. Các trường dữ liệu cá nhân ngoài ba cột nguồn không được nhận.

| Chỉ số khi cập nhật từ bộ v2 đã mô tả | Dự kiến |
| --- | ---: |
| K68 / K69 / K70 / K71 trong CSV | 1.753 / 2.912 / 3.970 / 4.129 |
| Hồ sơ cũ được giữ trong phạm vi | 8.635 |
| Thêm K71 | 4.129 |
| Ra khỏi phạm vi, K67 / K70 | 695 / 6 |
| Trong phạm vi / tổng hồ sơ vật lý sau apply | 12.764 / 13.465 |
| CLB, mã từ 1 đến 23 | 23 |

`removed` là số hồ sơ chuyển sang `OUT_OF_SCOPE`. `physical_after` trong dry-run là số dự kiến sau apply. Bộ công cụ chặn cả apply nếu CSV thiếu số lượng theo khóa, thiếu liên kết hoặc tên/email GVCN. Khi đúng dữ liệu mục tiêu nhưng biến động so với database khác dự kiến, apply thông thường dừng với `status=preview`. Quản trị viên cần kiểm tra lại các số đếm, file nguồn, và database đang kết nối. Chỉ khi chấp nhận chênh lệch, thêm `--reviewed-plan <plan_id>` lấy từ dry-run tương ứng vào lệnh apply sinh viên. Mã hết hiệu lực nếu nguồn hoặc danh sách thao tác đối chiếu thay đổi.

```powershell
py -3 $sync students --data-dir $data --apply
if ($LASTEXITCODE -ne 0) { throw "Danh mục sinh viên chưa được xác nhận, xem báo cáo rồi chạy lại dry-run" }
py -3 $sync clubs --data-dir $data --apply
if ($LASTEXITCODE -ne 0) { throw "Kiểm tra lại lần nhập CLB" }

# Xác nhận hai lần nhập có thể lặp lại an toàn
py -3 $sync students --data-dir $data --dry-run
py -3 $sync clubs --data-dir $data --dry-run
```

Kết quả apply thành công có `status=committed`. Với cùng bộ dữ liệu, dry-run sau apply phải có 0 thêm mới, 0 cập nhật, 0 ra khỏi phạm vi đối với sinh viên, 12.764 và 23 bản ghi tương ứng ở `unchanged`. Có thể chạy lại hai lệnh apply và các truy vấn bên dưới để kiểm chứng.

### Kiểm tra dữ liệu sau apply

```powershell
$sql = @'
SELECT cohort, count(*) FILTER (WHERE directory_scope='IN_SCOPE') AS in_scope,
       count(*) AS physical FROM academic_students WHERE NOT is_demo GROUP BY cohort ORDER BY cohort;
SELECT directory_scope,count(*) FROM academic_students WHERE NOT is_demo GROUP BY directory_scope;
SELECT count(*) AS physical, count(*) FILTER (WHERE directory_scope='IN_SCOPE') AS in_scope
FROM academic_students WHERE NOT is_demo;

SELECT count(*) FILTER (WHERE c.code IS NULL) AS missing_class,
       count(*) FILTER (WHERE t.teacher_key IS NULL OR nullif(trim(t.full_name),'') IS NULL) AS missing_advisor,
       count(*) FILTER (WHERE t.teacher_key IS NOT NULL AND nullif(trim(t.email),'') IS NULL) AS missing_email
FROM academic_students s LEFT JOIN academic_classes c ON c.code=s.class_code
LEFT JOIN academic_class_advisors a ON a.class_code=c.code AND a.academic_year='2026-2027'
LEFT JOIN academic_teachers t USING(teacher_key) WHERE s.directory_scope='IN_SCOPE' AND NOT s.is_demo;

SELECT (SELECT count(*) FROM academic_faculties WHERE NOT is_demo) AS faculties,
       (SELECT count(*) FROM academic_majors WHERE NOT is_demo) AS majors,
       (SELECT count(*) FROM academic_classes WHERE NOT is_demo) AS classes,
       (SELECT count(*) FROM academic_teachers WHERE NOT is_demo) AS teachers,
       (SELECT count(*) FROM academic_class_advisors a JOIN academic_classes c ON c.code=a.class_code WHERE a.academic_year='2026-2027' AND NOT c.is_demo) AS assignments;
SELECT count(*) AS clubs, count(DISTINCT organization_id) AS unique_ids,
       min(organization_id) AS first_id,max(organization_id) AS last_id FROM academic_clubs WHERE NOT is_demo;
SELECT organization_id,organization_name FROM academic_clubs WHERE NOT is_demo ORDER BY organization_id;
SELECT count(*) FILTER (WHERE listed) AS listed,
       count(*) FILTER (WHERE listed AND loan_authorized) AS loan_authorized FROM rooms;
SELECT count(*) AS intervals FROM academic_occurrences;
'@
$sql | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub
```

Ba số thiếu lớp/GVCN/email dự kiến đều bằng 0. Các danh mục đối chiếu gồm 8 khoa/viện, 20 ngành, 220 lớp, 251 giảng viên, 220 phân công trong năm, 105 phòng/địa điểm được liệt kê, 83 phòng có quyền mượn và 21.376 khoảng lịch học.

### Schema và API 2A

* V11 bổ sung `academic_students.directory_scope`. Hồ sơ V10 khởi đầu ở `LEGACY`. Đồng bộ theo MSSV chuyển hồ sơ trong v5 sang `IN_SCOPE` và hồ sơ vắng mặt sang `OUT_OF_SCOPE`. Lớp, ngành, giảng viên, phân công, liên kết tài khoản và lịch sử vẫn được lưu. Phạm vi thể hiện bộ danh mục demo. `SOURCE_ONLY` tiếp tục mô tả mức xác minh của nguồn. Với hồ sơ v5, `source_ref` và `source_line` trỏ về CSV mới, năm/học kỳ nguồn để trống vì CSV này không cung cấp.
* `academic_student_accounts` dùng `user_id` làm khóa chính tham chiếu `users` và `student_code` duy nhất tham chiếu `academic_students`. Bảng mới ban đầu rỗng. Chỉ quản trị viên có quyền ghi database mới gắn danh tính đã đối chiếu. Trong demo dùng hồ sơ **giả lập** để liên kết với tài khoản thử. Phiên xác thực hiện có cung cấp ID người dùng. Liên kết và dữ liệu quyền đại diện của P1 phục vụ hai mục đích riêng. Tài khoản đã liên kết hồ sơ ngoài phạm vi bị chặn khi gửi đơn mới hoặc điều chỉnh. Lịch sử cũ tiếp tục theo quyền hiện tại.
* `academic_clubs` lưu mã nguồn và tên tiếng Việt. Bảng `organizations` của P1 yêu cầu tài khoản người xác nhận. Nhập CLB vào danh mục chỉ phục vụ tra cứu. PostgreSQL dùng extension `unaccent` có trong image Compose để tìm theo tên.

| GET | Quyền | Kết quả |
| --- | --- | --- |
| `/api/academic/students/me` | Sinh viên đã đăng nhập | `studentCode`, `fullName`, `classCode`, `advisorName`, `advisorEmail`, `academicYear` từ liên kết của chính tài khoản |
| `/api/academic/students/{mssv}` | PĐT | Hồ sơ hiện có, bổ sung `directoryScope` |
| `/api/academic/clubs?q=…` | Đã đăng nhập | Mảng `organizationId`, `organizationName`. Bỏ `q` để xem tất cả. Chuỗi con ở mọi vị trí, hỗ trợ dấu tiếng Việt, chữ hoa/thường. Không khớp trả `[]` |

API hồ sơ trả 404 `STUDENT_NOT_LINKED`, 403 `STUDENT_OUT_OF_SCOPE`, 409 `ADVISOR_MISSING` hoặc 409 `ADVISOR_EMAIL_MISSING` theo từng trường hợp. Chưa đăng nhập trả 401. Demo không tự liên kết qua email hoặc MSSV nhập ở frontend. Để kiểm thử bằng hai định danh **giả lập** đã xác minh, quản trị viên mở `docker compose exec postgres psql -X -U studenthub -d studenthub` rồi chạy các lệnh sau. Đối chiếu kết quả `INSERT 0 1`. Ràng buộc duy nhất từ chối việc gán chồng một liên kết hiện có.

```sql
\prompt 'Mã tài khoản sinh viên thử: ' demo_user
\prompt 'MSSV giả lập đã đối chiếu: ' fixture_code
INSERT INTO academic_student_accounts(user_id,student_code)
SELECT u.id,s.student_code FROM users u CROSS JOIN academic_students s
WHERE u.user_code=:'demo_user' AND u.role='STUDENT' AND u.active
  AND s.student_code=:'fixture_code' AND s.directory_scope='IN_SCOPE';
```

## Nhập bộ học vụ v2 ban đầu

Flyway V10 tạo danh mục khoa/viện, ngành, lớp khóa học, sinh viên, giảng viên và phân công GVCN. Các danh mục dùng khóa nguồn dạng chuỗi. Một khoa có nhiều ngành và giảng viên. Một ngành có nhiều lớp và sinh viên. Sinh viên có thể thiếu ngành hoặc lớp nếu nguồn để trống. Khi nguồn nêu lớp, mã ngành của sinh viên phải khớp lớp. Khóa `(class_code, academic_year)` xác định duy nhất một phân công. Một giảng viên có thể nhận nhiều phân công thuộc các lớp và ngành khác nhau.

Hồ sơ sinh viên lấy từ `students_final.csv` và ghi nhận nguồn học kỳ II năm học 2025–2026. Trạng thái `SOURCE_ONLY` cho biết hồ sơ và khóa tuyển sinh chỉ dựa trên dữ liệu nguồn. Không dùng nhóm nguồn hoặc GVCN ứng viên để gán lớp. Giữ `source_group` nếu có, kể cả nhóm I-IT20. Mã ngành lấy từ mã chuẩn đầy đủ của CSV. Mỗi bản ghi lưu số dòng nguồn. Tên tệp gốc được xác định theo bảng tương ứng, và trường `source_ref` bổ sung nếu CSV cung cấp.

`teacher_key` là khóa nội bộ, còn `official_code` là mã giảng viên chính thức nếu được nguồn ghi nhận riêng. Nếu tệp chỉ có mã chính thức và cột được xác định rõ là `official_code`, dùng chính mã đó làm khóa ổn định. Cột chung như `teacher_code` chỉ được coi là khóa tra cứu nguồn trừ khi có ánh xạ rõ ràng sang mã chính thức. Import không ghép theo tên, email hoặc trường trạng thái. Trường `source_status` giữ giá trị gốc. Khác biệt chính tả trong hai bản ghi được giữ nguyên đến khi có xác minh nguồn. Danh mục học vụ không cấp tài khoản, mật khẩu, tư cách đại diện lớp hay quyền xác nhận P1.

## Cập nhật và sao lưu trên PowerShell

Dùng Docker Desktop ở chế độ Linux containers và Python 3.10 trở lên. Chạy từ thư mục repo đang chứa cấu hình Compose và volume hiện tại.

```powershell
git switch main
if ($LASTEXITCODE -ne 0) { throw "Không chuyển được sang main." }
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Không cập nhật được main." }

docker compose up -d --wait postgres
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f /tmp/studenthub-before-v10.dump
if ($LASTEXITCODE -ne 0) { throw "PostgreSQL backup failed" }
New-Item -ItemType Directory -Force .data | Out-Null
docker compose cp postgres:/tmp/studenthub-before-v10.dump .data/studenthub-before-v10.dump
if ($LASTEXITCODE -ne 0) { throw "Copying the backup failed" }

docker compose up -d --build
if ($LASTEXITCODE -ne 0) { throw "Docker build or startup failed" }
docker compose logs --tail 80 backend
Invoke-RestMethod http://localhost:8080/actuator/health
```

Backend tự áp dụng Flyway V10 khi khởi động. Đợi health báo `UP` trước khi dùng `--apply`. Giữ bản dump trong thư mục được bỏ qua bởi Git.

## Kiểm tra và nhập dữ liệu

Công cụ nhận sáu CSV, đọc UTF-8 có hoặc không có BOM. README và các báo cáo nguồn chỉ dùng để đối chiếu. Thư mục v2 có thể nằm ngoài repo. Công cụ xử lý tại chỗ và chỉ báo tên tệp, số dòng, loại lỗi và số lượng. Chạy mặc định hoặc với `--dry-run` chỉ đọc dữ liệu nguồn. `--apply` thực hiện một giao dịch PostgreSQL. Bản ghi trùng hoàn toàn được đếm vào `skipped`. Khóa trùng với dữ liệu mâu thuẫn, mã tham chiếu sai hoặc vi phạm ràng buộc làm lần nhập thất bại. Các ô trống không ghi đè giá trị đã lưu và các bản ghi vắng trong lần nhập mới vẫn được giữ.

```powershell
$data = ".data/studenthub_academic_data_v2"
py -3 tools/academic_directory/import_data.py --data-dir $data --dry-run
if ($LASTEXITCODE -ne 0) { throw "Resolve CSV validation errors before apply" }

# Sau khi đối chiếu báo cáo dry-run với README và báo cáo nguồn
py -3 tools/academic_directory/import_data.py --data-dir $data --apply
if ($LASTEXITCODE -ne 0) { throw "Academic directory import failed" }
```

Đối chiếu `difference`, `cohorts`, `classes_without_assigned_teacher` và `advisors_with_name_and_email`. Mốc đối chiếu theo tệp là 9.336 sinh viên, 251 giảng viên, 8 khoa/viện, 20 ngành, 220 lớp và 220 phân công. Số GVCN có tên và email được đếm theo giảng viên duy nhất có phân công, mốc 15. Sau apply, mỗi tệp có `inserted`, `updated`, `unchanged`, `skipped` và `errors`. Dry-run kiểm tra nguồn ngoại tuyến, vì vậy các chỉ số so với trạng thái PostgreSQL chỉ xuất hiện khi apply thành công.

### Header nguồn và ánh xạ tùy chọn

Công cụ nhận các tên chuẩn dưới đây và một số biến thể tiếng Việt hoặc tiếng Anh. Dấu `*` là cột bắt buộc. Với bảng giảng viên, có thể dùng `official_code` thay `teacher_key` nếu mã chính thức là khóa duy nhất trong nguồn. Tệp phân công có thể bỏ cột năm học vì phạm vi được xác định bằng tên tệp. Ô mã giảng viên có thể trống để biểu thị chưa có phân công.

| CSV | Trường chuẩn |
| --- | --- |
| `faculties.csv` | `code*`, `name*` |
| `majors.csv` | `code*`, `faculty_code*`, `name*`, `english_name` |
| `classes.csv` | `code*`, `major_code*`, `cohort*`, `source_group` |
| `teachers_final.csv` | `teacher_key*`, `full_name*`, `official_code`, `email`, `academic_title`, `academic_degree`, `faculty_code`, `source_status`, `source_ref` |
| `students_final.csv` | `student_code*`, `full_name*`, `cohort`, `major_code`, `class_code`, `email`, `source_group`, `source_ref` |
| `class_advisors_2026_2027.csv` | `class_code*`, `teacher_key*`, `academic_year`, `source_ref` |

Kiểm tra dòng header bằng `Get-Content (Join-Path $data "students_final.csv") -Encoding UTF8 -TotalCount 1`. Nếu CSV có tên khác hoặc nhiều cột tương tự, tạo tệp `.data/directory-columns.json` theo dạng sau với **tên header thực tế**. Lưu bằng UTF-8.

```json
{
  "students_final.csv": {
    "student_code": "Mã SV",
    "full_name": "Tên đầy đủ"
  },
  "teachers_final.csv": {
    "teacher_key": "ID nội bộ",
    "official_code": "Mã gốc"
  }
}
```

Thêm `--columns .data/directory-columns.json` vào cả dry-run và apply. Kiểm tra `unmapped_fields` để phát hiện trường chuẩn chưa có ánh xạ. Các cột không được ánh xạ không được lưu vào PostgreSQL. Khóa giảng viên trong phân công có thể là `teacher_key` hoặc mã chính thức khi khớp duy nhất một giảng viên trong tệp. Luôn tách mã nội bộ bổ sung khỏi cột mã chính thức.

## Kiểm tra số lượng sau import

```powershell
$query = @'
SELECT 'faculties' AS dataset,count(*) AS rows FROM academic_faculties WHERE NOT is_demo
UNION ALL SELECT 'majors',count(*) FROM academic_majors WHERE NOT is_demo
UNION ALL SELECT 'classes',count(*) FROM academic_classes WHERE NOT is_demo
UNION ALL SELECT 'teachers',count(*) FROM academic_teachers WHERE NOT is_demo
UNION ALL SELECT 'students',count(*) FROM academic_students
UNION ALL SELECT 'advisors_2026_2027',count(*) FROM academic_class_advisors a JOIN academic_classes c ON c.code=a.class_code WHERE a.academic_year='2026-2027' AND NOT c.is_demo;
SELECT cohort,count(*) FROM academic_students WHERE NOT is_demo GROUP BY cohort ORDER BY cohort;
SELECT count(DISTINCT a.teacher_key) AS advisors_with_email
FROM academic_class_advisors a JOIN academic_teachers t ON t.teacher_key=a.teacher_key
WHERE a.academic_year='2026-2027' AND NOT t.is_demo AND t.email IS NOT NULL;
'@
docker compose exec -T postgres psql -U studenthub -d studenthub -c $query
```

## API tra cứu

Tất cả endpoint dùng tiền tố `/api/academic`, yêu cầu token phiên hiện tại. Phân trang dùng `page` từ 0 và `size` từ 1 đến 100, mặc định 25.

| GET | Quyền | Kết quả |
| --- | --- | --- |
| `/faculties` | Đã đăng nhập | Khoa/viện |
| `/faculties/{code}/majors` | Đã đăng nhập | Ngành theo khoa/viện |
| `/classes?code=K69E&cohort=K69&major=E-EC` | Đã đăng nhập | Lọc theo tiền tố mã lớp, khóa, ngành |
| `/classes/{code}` | Đã đăng nhập | Lớp, khóa, ngành, khoa/viện |
| `/classes/{code}/advisor?academicYear=2026-2027` | PĐT | Chi tiết lớp, tên và email GVCN theo năm |
| `/students/{mssv}` | PĐT | Một hồ sơ theo MSSV chính xác |
| `/teachers?q=…` | PĐT | Tìm theo tên hoặc mã chính xác, có phân trang |

Tra cứu GVCN trả `ASSIGNED`, `EMAIL_MISSING` hoặc `NO_ASSIGNMENT`. Lớp không tồn tại trả HTTP 404. Phân công mâu thuẫn bị từ chối khi import và không xuất hiện trong kết quả API.

Ví dụ dùng phiên PĐT demo trong môi trường cục bộ. Kết quả chứa thông tin liên hệ, nên xem tại máy được phép dùng dữ liệu.

```powershell
$password = Read-Host "Mật khẩu PĐT demo"
$body = @{ email = "pdt.demo@vnu.edu.vn"; password = $password } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri "http://localhost:8080/api/auth/login" -ContentType "application/json" -Body $body
$headers = @{ Authorization = "Bearer $($session.token)" }
Invoke-RestMethod -Headers $headers -Uri "http://localhost:8080/api/academic/classes/K69E-EC1/advisor?academicYear=2026-2027"
```
