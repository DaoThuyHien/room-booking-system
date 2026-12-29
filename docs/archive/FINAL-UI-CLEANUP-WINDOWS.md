# StudentHub Demo · FINAL UI CLEANUP trên Windows

Dùng repository `kimanh15/room-booking-system`, nhánh `studenthub-p1-p2-recovered` và project Compose `studenthub-p1`. Website chính vẫn chạy tại `http://localhost:5173` theo giờ thực. Chạy các khối PowerShell trong thư mục repo và giữ cùng một cửa sổ. Quy trình giữ dữ liệu, ảnh hiện có, volume và cấu hình email/Camunda.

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
$dump = 'studenthub-before-ui-cleanup-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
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

- CVHT, chủ nhiệm CLB và giảng viên nghiên cứu mở lịch sử xác nhận. Quyết định đồng ý có nhãn xanh **Đã đồng ý**, quyết định từ chối có nhãn đỏ **Đã từ chối**.
- PĐT mở **Theo dõi bàn giao**. Nút **Hủy lịch** nằm ở cột **Thao tác** và xuất hiện khi có lượt còn đủ điều kiện. Mở popup và kiểm tra lý do bắt buộc.
- PĐT và nhân viên mở trang thiết bị, dùng thẻ hoặc bộ lọc **Chưa kiểm kê**. Phòng có danh mục đầy đủ vẫn nằm trong nhóm này cho tới lần kiểm kê thực tế đầu tiên của nhân viên.
- Sinh viên mở **Danh sách yêu cầu** và thử nút **Tạo yêu cầu** cạnh nút làm mới. Kiểm tra một hồ sơ thường và một hồ sơ nhiều lượt. Tiến trình giữ bảy bước. Lý do nằm ngay bên dưới, trước **Thông tin đăng ký**. Một lượt bị hủy vẫn được hiển thị riêng khi các lượt còn lại tiếp tục hoặc đã hoàn tất.

Phiên bản này giữ Flyway V24 và dùng dữ liệu đang có trên Windows. Quy trình cập nhật chỉ build hai ứng dụng. Không có bước nhập học vụ, khởi tạo thiết bị hay cập nhật hồ sơ mẫu.

## 4. Kiểm thử và ảnh QA

Maven 54/54, frontend 17/17, REST P1 20/20 trong giờ làm việc QA, production build và sáu kịch bản Camunda P1–P4 đạt. Chromium desktop/mobile kiểm tra cả ba nhóm người xác nhận, popup hủy, kiểm kê, lý do riêng, hồ sơ nhiều lượt và nút tạo yêu cầu. QA dùng tài khoản và hồ sơ tổng hợp.

- [Nhãn xác nhận](../images/final-ui-cleanup/signer-desktop.webp) và [nút tạo yêu cầu](../images/final-ui-cleanup/create-button.webp)
- [Theo dõi bàn giao desktop](../images/final-ui-cleanup/handover-desktop.webp) và [mobile](../images/final-ui-cleanup/handover-mobile.webp)
- [Thiết bị desktop](../images/final-ui-cleanup/equipment-desktop.webp) và [mobile](../images/final-ui-cleanup/equipment-mobile.webp)
- [Tiến trình bảy bước](../images/final-ui-cleanup/progress-mobile.webp) và [card lý do](../images/final-ui-cleanup/reason-mobile.webp)
