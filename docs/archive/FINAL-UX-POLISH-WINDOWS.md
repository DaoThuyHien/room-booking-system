# StudentHub Demo · FINAL UX POLISH trên Windows

Dùng repository `kimanh15/room-booking-system`, nhánh `studenthub-p1-p2-recovered` và project Compose `studenthub-p1`. Chạy các khối PowerShell trong thư mục repo, cùng một cửa sổ. Website chính vẫn dùng `http://localhost:5173`, Nginx, Microsoft Dev Tunnels, TinyURL và cấu hình email hiện có.

## 1. Kiểm tra và sao lưu

Dán **nguyên khối**. Chỉ tiếp tục khi thấy đúng project, nhánh và bản sao lưu có thể liệt kê bằng `pg_restore`.

```powershell
$ErrorActionPreference = 'Stop'
$branch = 'studenthub-p1-p2-recovered'
function Invoke-StudentHub {
    & docker compose -p studenthub-p1 @args
    if ($LASTEXITCODE -ne 0) { throw "Compose studenthub-p1 lỗi ($LASTEXITCODE)." }
}
$remote = git remote get-url origin
if ($LASTEXITCODE -ne 0 -or $remote -notmatch '^((https://|ssh://git@)github\.com/|git@github\.com:)kimanh15/room-booking-system(\.git)?/?$') {
    throw 'Kiểm tra repo và remote.'
}
if ((git branch --show-current) -ne $branch -or (git status --porcelain)) {
    throw 'Cần đúng nhánh và working tree sạch.'
}
$config = Invoke-StudentHub config --format json | ConvertFrom-Json
if ($config.name -ne 'studenthub-p1' -or
    $config.services.postgres.environment.POSTGRES_DB -ne 'studenthub' -or
    $config.volumes.postgres_data.name -ne 'studenthub-p1_postgres_data' -or
    $config.volumes.camunda_data.name -ne 'studenthub-p1_camunda_data') { throw 'Sai project hoặc volume.' }
Invoke-StudentHub ps
$pg = Invoke-StudentHub ps --status running -q postgres
if (!$pg) { throw 'PostgreSQL chính chưa chạy.' }
$mounts = docker inspect --format '{{range .Mounts}}{{println .Name}}{{end}}' $pg
if ($LASTEXITCODE -ne 0 -or $mounts -notcontains 'studenthub-p1_postgres_data') { throw 'Sai volume PostgreSQL đang chạy.' }
New-Item -ItemType Directory -Force .data | Out-Null
$dump = 'studenthub-before-ux-polish-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
Invoke-StudentHub exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
$index = @(Invoke-StudentHub exec -T postgres pg_restore --list "/tmp/$dump")
if ($index.Count -eq 0) { throw 'Dump không có danh mục đọc được.' }
Invoke-StudentHub cp "postgres:/tmp/$dump" ".data/$dump"
$backup = (Get-Item -LiteralPath ".data/$dump").FullName
if ((Get-Item -LiteralPath $backup).Length -le 0) { throw 'Dump rỗng.' }
$backup
```

## 2. Cập nhật và build ứng dụng

Dán **nguyên khối** sau khi đã sao lưu. Chờ backend `UP`, đủ V1–V24 và frontend HTTP 200. Nếu lỗi dùng `Invoke-StudentHub logs --tail 100 backend postgres camunda frontend` để xem lỗi đầu tiên trước khi thử lại.

```powershell
git fetch origin "refs/heads/$branch"
if ($LASTEXITCODE -ne 0) { throw 'Fetch nhánh thất bại.' }
$release = git rev-parse FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được SHA.' }
git merge --ff-only $release
if ($LASTEXITCODE -ne 0 -or (git rev-parse HEAD) -ne $release) { throw 'HEAD chưa khớp remote.' }
git log -1 --oneline
Invoke-StudentHub build backend frontend
Invoke-StudentHub up -d --no-deps --no-build backend
$health = $null
for ($i = 0; $i -lt 60; $i++) {
    try { $health = Invoke-RestMethod 'http://localhost:8080/actuator/health' -TimeoutSec 3 } catch {}
    if ($health.status -eq 'UP') { break }
    Start-Sleep -Seconds 2
}
if ($health.status -ne 'UP') { throw 'Backend chưa UP.' }
$versions = @(Invoke-StudentHub exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT version FROM flyway_schema_history WHERE success ORDER BY version::integer')
if (($versions -join ',') -ne ((1..24) -join ',')) { throw 'Kiểm tra Flyway V1 đến V24.' }
Invoke-StudentHub up -d --no-deps --no-build frontend
if ((Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 10).StatusCode -ne 200) {
    throw 'Frontend chưa trả HTTP 200.'
}
```

## 3. Nghiệm thu tại website chính

- Đăng nhập sinh viên. Trong **Danh sách yêu cầu → Từ chối / quá hạn**, mở một hồ sơ quá hạn xác nhận và một hồ sơ quá hạn xét duyệt. Card chỉ có giai đoạn, thời điểm và lý do. Mở thêm một đơn do người xác nhận từ chối để đối chiếu tên người xử lý.
- Mở hồ sơ PĐT đã hủy lịch, chẳng hạn **P1-000012** nếu hồ sơ này vẫn có trên máy. Kiểm tra **Điều chỉnh** nằm cạnh **Làm mới**. Bấm **Điều chỉnh**, đối chiếu thông tin điền sẵn, chọn thời gian hợp lệ và dùng **Kiểm tra phòng khả dụng**. Chỉ gửi đơn tổng hợp nếu được phép thực hiện thử trên website chính. Khi gửi, kiểm tra mã mới, luồng xác nhận mới và lịch sử của mã cũ.
- Với tài khoản PĐT và nhân viên, mở chi tiết ba hồ sơ minh họa trong **Theo dõi bàn giao**. Đối chiếu trả bình thường, gia hạn và sự cố. Kiểm tra lịch nếu có nhiều lượt, đủ thiết bị, trạng thái so sánh, nguồn ảnh và popup ảnh. Với các bản ghi đang xử lý, kiểm tra nút theo quyền. Chỉ đọc các hồ sơ mẫu khi nghiệm thu.
- Dùng email tạo mới từ một hồ sơ QA hoặc hộp thư thử đã cấu hình để kiểm tra câu “Bạn vui lòng truy cập StudentHub Demo, điều chỉnh đơn đăng ký và gửi lại yêu cầu để được xem xét.” Đối chiếu phần mở đầu với người xác nhận cấp 1 hoặc PĐT, cùng lý do cụ thể. Dữ liệu email đã gửi vẫn theo nội dung tại thời điểm gửi.

Flyway giữ V24. Các lệnh build và khởi động lại chỉ áp dụng cho backend và frontend. Dữ liệu học vụ, 105 phòng, snapshot thiết bị, ảnh, volume và cấu hình Camunda, SMTP dùng lại trên Windows.

## 4. Kết quả QA và ảnh Chromium

Maven 55/55, frontend 18/18, production build và REST P1 20/20 (giờ làm việc mô phỏng trong QA) đạt. Sáu kịch bản Camunda P1–P4 và kiểm thử SMTP qua hộp thư cục bộ đạt. Chromium desktop/mobile kiểm tra 12 hồ sơ không thành công, ba hồ sơ mẫu, lịch nhiều lượt, các quyền thao tác và ảnh minh chứng. QA dùng dữ liệu tổng hợp.


- [Card quá hạn trên mobile](../images/final-ux-polish/student-expiry-mobile.webp)
- [Form Điều chỉnh trên mobile](../images/final-ux-polish/student-reapply-mobile.webp)
- [Chi tiết PĐT trên desktop](../images/final-ux-polish/pdt-desktop-normal.webp)
- [Thông tin gia hạn trên desktop](../images/final-ux-polish/pdt-desktop-extension.webp)
- [Chi tiết sự cố của nhân viên trên mobile](../images/final-ux-polish/staff-mobile-incident.webp) và [popup ảnh](../images/final-ux-polish/return-photo-mobile.webp)
