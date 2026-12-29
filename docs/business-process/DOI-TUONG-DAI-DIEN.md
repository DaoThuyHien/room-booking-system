# P1 · Đối tượng đại diện

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Form mượn phòng hỗ trợ Lớp, Câu lạc bộ và Khác. Tài khoản sinh viên, quyền gửi thay đơn vị và tài khoản được phân công xác nhận là ba quan hệ riêng trong PostgreSQL.

| Lựa chọn | Dữ liệu khi gửi đơn | Căn cứ xác nhận |
| --- | --- | --- |
| Lớp | Backend lấy lớp và GVCN năm 2026–2027 qua liên kết tài khoản–MSSV, kiểm tra phạm vi hồ sơ | Đơn vị P1 gắn đúng lớp, sinh viên được cấp quyền đại diện, tài khoản CVHT đang hoạt động đúng tên và email GVCN |
| Câu lạc bộ | Sinh viên chọn ID từ danh mục và nhập tên, email chủ nhiệm. Backend đọc lại tên CLB theo ID | Đơn vị P1 gắn đúng ID CLB, quyền đại diện của sinh viên và tài khoản chủ nhiệm được phân công khớp tên, email |
| Khác | Sinh viên nhập tên đơn vị, tên, vai trò và email người xác nhận | Đơn vị P1 loại OTHER có tên, vai trò và tài khoản xác nhận đã được quản trị viên đối chiếu, sinh viên có quyền đại diện |

Nếu thiếu phân công có thẩm quyền, backend trả `403 REPRESENTATION_UNVERIFIED` trước khi tạo đơn. Trường hợp sinh viên tự nhập email của mình trả `400 SELF_CONFIRMATION`. Tài khoản chưa liên kết, hồ sơ ngoài phạm vi hoặc thiếu thông tin GVCN có thông báo riêng. Một tổ chức có tên trong danh mục vẫn cần phân công và quyền đại diện. Các tài khoản demo chỉ xác nhận được đơn giao đích danh cho mình, bằng token dùng một lần trong outbox. Khi đơn vị thu hồi hoặc đổi tài khoản xác nhận, liên kết cũ của đơn V12 không đủ để xác nhận. Email được ghi vào outbox hiện có để trình diễn.

Ảnh giao diện chạy với dữ liệu giả lập: [Lớp](../images/representatives/class.png) · [Câu lạc bộ](../images/representatives/club.png) · [Gợi ý khi nhập DO H](../images/representatives/club-suggestions.png) · [Khác](../images/representatives/other.png).

## Cập nhật bản đang sử dụng trên Windows

Mở PowerShell trong repo dùng với volume 2A hiện tại. Sao lưu trước khi backend khởi động với migration V12.

```powershell
git switch main
if ($LASTEXITCODE -ne 0) { throw "Kiểm tra nhánh đang dùng" }
docker compose up -d --wait postgres
if ($LASTEXITCODE -ne 0) { throw "PostgreSQL chưa sẵn sàng" }
$dump = "studenthub-before-v12-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
New-Item -ItemType Directory -Force .data | Out-Null
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw "Sao lưu thất bại" }
docker compose exec -T postgres pg_restore --list "/tmp/$dump" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không đọc được bản sao lưu" }
docker compose cp "postgres:/tmp/$dump" ".data/$dump"
if ($LASTEXITCODE -ne 0) { throw "Chưa sao chép được bản sao lưu" }
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Pull thất bại" }
git log -1 --oneline
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { throw "Build hoặc khởi động thất bại" }
docker compose logs --tail 80 backend
Invoke-RestMethod http://localhost:8080/actuator/health
docker compose exec -T postgres psql -U studenthub -c "SELECT version,success FROM flyway_schema_history WHERE version='12'"
```

Bản chính mở tại `http://localhost:5173`. V12 bổ sung ánh xạ trên bảng tổ chức và bảng lịch sử đại diện, không nhập dữ liệu mẫu. Với tài khoản đã liên kết nhưng chưa có quyền đại diện, form Lớp điền được thông tin và backend báo thiếu quyền khi gửi. Với một hồ sơ thật, quản trị viên cần xác minh độc lập người đại diện và tài khoản người ký trước khi cấu hình `organizations.class_code`, `organizations.club_id` hoặc tổ chức loại `OTHER` có `confirmer_role`; gắn `approver_id` và cấp `organization_members.can_book` cho đúng người. Hướng dẫn liên kết danh tính nằm trong [tài liệu 2A](../database/NHAP-DANH-MUC-HOC-VU.md). Không gán tài khoản dùng chung cho người thật.

## Chạy thử với dữ liệu giả lập riêng

Dùng Docker Compose từ 2.24.4. Các lệnh sau tạo project **studenthub-2b-demo** với volume PostgreSQL, Camunda và cổng truy cập riêng. Chỉ chạy hai fixture một lần trên database thử mới. Fixture phòng yêu cầu danh mục phòng trống. Fixture đại diện yêu cầu danh mục học vụ trống và từ chối database chứa phòng nhập từ CSV.

```powershell
$demo = @("-p","studenthub-2b-demo","-f","compose.yaml","-f","tools/demo/compose/compose.representative-demo.yaml")
docker compose @demo up -d --build
if ($LASTEXITCODE -ne 0) { throw "Không khởi động được project thử" }
docker compose @demo logs --tail 80 backend
Invoke-RestMethod http://localhost:28081/actuator/health

# Khi backend báo UP và đã có các tài khoản demo
docker compose @demo cp tests/fixtures/p1_fixture.sql postgres:/tmp/rooms-demo.sql
docker compose @demo exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -f /tmp/rooms-demo.sql
if ($LASTEXITCODE -ne 0) { throw "Kiểm tra project và dữ liệu phòng thử" }
docker compose @demo cp tests/fixtures/representative_fixture.sql postgres:/tmp/representatives-demo.sql
docker compose @demo exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -f /tmp/representatives-demo.sql
if ($LASTEXITCODE -ne 0) { throw "Kiểm tra project và danh mục học vụ thử" }
```

1. Mở `http://localhost:25174`, chọn **Đăng nhập với tài khoản → Sinh viên Demo**. Vào **Thủ tục hành chính → Tạo yêu cầu → Mượn phòng học/hội trường**.
2. Chọn **Lớp**. Tài khoản sinh viên thử được liên kết qua `academic_student_accounts` với MSSV giả lập `DEMO-2B-01`. Kiểm tra lớp `K71-DEMO`, GVCN `Cố vấn Demo`, email `cvht.demo@vnu.edu.vn`. Cả ba trường chỉ đọc.
3. Chọn **Câu lạc bộ**. Nhấn vào ô tìm để xem danh mục. Nhập `DO H`, dùng phím mũi tên và Enter để chọn **Câu lạc bộ Đồ họa Demo**. Điền **Chủ nhiệm CLB Demo**, `clb.demo@vnu.edu.vn`. Hai CLB mẫu còn lại chỉ có trong danh mục, có thể dùng để thử nhánh thiếu phân công.
4. Chọn **Khác** và kiểm tra các trường vừa nhập đã được xóa. Đơn vị thử là **Nhóm học tập Demo**, người xác nhận **Cố vấn Demo**, vai trò **Phụ trách nhóm**, email `cvht.demo@vnu.edu.vn`.
5. Với từng lựa chọn, điền mục đích, chọn thời gian hợp lệ trước ít nhất 48 giờ, tìm phòng, chọn phòng và gửi. Dùng các khung giờ khác nhau để thử ba đơn.
6. Đăng nhập tài khoản **Cố vấn Demo** cho Lớp/Khác hoặc **Chủ nhiệm CLB Demo** cho CLB. Mở liên kết của đúng đơn trong hộp thư demo và xác nhận. Đăng nhập **PĐT** để duyệt trong giờ làm việc. Đối chiếu đơn vị, họ tên, vai trò và email trên chi tiết đơn ở cả ba tài khoản.

Để mở liên kết ở bước 6, đăng nhập **trên website** bằng đúng tài khoản xác nhận. Lấy ID số ở cuối URL trang chi tiết đơn. Chạy PowerShell sau cho project thử. API outbox yêu cầu phiên của chính người nhận. Dùng tài khoản `clb.demo@vnu.edu.vn` cho đơn CLB.

```powershell
$requestId = [long](Read-Host "ID số của đơn")
$signer = Read-Host "Email tài khoản xác nhận demo"
$body = @{ email=$signer; password="Demo@123456" } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri http://localhost:28081/api/auth/login -ContentType application/json -Body $body
$mail = Invoke-RestMethod -Uri http://localhost:28081/api/outbox -Headers @{Authorization="Bearer " + $session.token}
$link = $mail | Where-Object { $_.requestId -eq $requestId -and $_.confirmationToken } | Sort-Object id -Descending | Select-Object -First 1
if (-not $link) { throw "Chưa có liên kết cho tài khoản và đơn này" }
Start-Process ("http://localhost:25174/confirm/{0}?token={1}" -f $requestId,[uri]::EscapeDataString($link.confirmationToken))
```

Sau lần đầu, chỉ cần `docker compose @demo up -d` để mở lại bộ thử. Dùng `docker compose @demo stop` khi thử xong.

## API và lưu trữ

* `GET /api/academic/students/me` và `GET /api/academic/clubs?q=…` sử dụng phiên hiện tại. Gợi ý CLB hỗ trợ tìm chuỗi con tiếng Việt có/không dấu, tải lại khi lỗi và điều khiển bằng bàn phím.
* `POST /api/requests` và `PATCH /api/requests/{id}` nhận trường `representative` theo ba mẫu bên dưới cùng các trường thời gian, phòng và khóa idempotency hiện có. Backend tự xác định ID đơn vị và người xác nhận. Các client gửi đơn mới cần dùng hợp đồng này. Đọc đơn, xác nhận bằng token, quyết định PĐT và các timer tiếp tục dùng các endpoint P1 hiện có.

```json
{"type":"CLASS"}
```
```json
{"type":"CLUB","clubId":1,"signerName":"Chủ nhiệm CLB Demo","signerEmail":"clb.demo@vnu.edu.vn"}
```
```json
{"type":"OTHER","groupName":"Nhóm học tập Demo","signerName":"Cố vấn Demo","signerRole":"Phụ trách nhóm","signerEmail":"cvht.demo@vnu.edu.vn"}
```

* `booking_representatives` lưu một bản chụp gắn với ID đơn trong cùng giao dịch. `organizationName`, `organizationType`, `approverName` và `approverEmail` trả theo bản chụp, kèm `clubId`, `signerRole`, `academicYear` khi áp dụng. Đơn trước V12 tiếp tục đọc theo các khóa ngoại P1 cũ. Điều chỉnh tạo đơn mới và xác minh lại tư cách đại diện tại thời điểm gửi.
