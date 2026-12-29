# StudentHub Demo · FINAL POLISH trên Windows

Áp dụng cho repository `kimanh15/room-booking-system`, nhánh `studenthub-p1-p2-recovered`. Website chính chạy thời gian thực ở `http://localhost:5173`, thuộc Compose project `studenthub-p1`. Bản này dùng schema V23 hiện hành. Các bước dưới đây giữ volume, cấu hình Camunda/email, ảnh và dataset K67–K70 đã đồng bộ. Dùng chung một cửa sổ PowerShell ở thư mục repo.

## 1. Xác nhận dự án và sao lưu

Dán **nguyên khối**. Nếu repo, database hoặc volume khác dự kiến, dừng trước khi cập nhật.

```powershell
$ErrorActionPreference = 'Stop'
$branch = 'studenthub-p1-p2-recovered'
function Invoke-PolishCompose {
    & docker compose -p studenthub-p1 @args
    if ($LASTEXITCODE -ne 0) { throw "Lệnh Compose lỗi ($LASTEXITCODE)." }
}
$remote = git remote get-url origin
if ($LASTEXITCODE -ne 0 -or $remote -notmatch '^((https://|ssh://git@)github\.com/|git@github\.com:)kimanh15/room-booking-system(\.git)?/?$') {
    throw 'Kiểm tra remote origin.'
}
if ((git branch --show-current) -ne $branch -or (git status --porcelain)) {
    throw 'Cần đúng nhánh phát hành và working tree sạch.'
}
git log -1 --oneline
Invoke-PolishCompose ps
$db = Invoke-PolishCompose ps --status running -q postgres
if (!$db) { throw 'PostgreSQL của website chính chưa chạy.' }
$mounts = docker inspect --format '{{range .Mounts}}{{println .Name}}{{end}}' $db
if ($LASTEXITCODE -ne 0 -or $mounts -notcontains 'studenthub-p1_postgres_data') {
    throw 'Volume PostgreSQL khác website chính.'
}
$config = Invoke-PolishCompose config --format json | ConvertFrom-Json
if ($config.services.postgres.environment.POSTGRES_DB -ne 'studenthub' -or
    $config.volumes.camunda_data.name -ne 'studenthub-p1_camunda_data') {
    throw 'Kiểm tra database và volume Camunda.'
}
New-Item -ItemType Directory -Force .data | Out-Null
$dump = 'studenthub-before-polish-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
Invoke-PolishCompose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
$index = @(Invoke-PolishCompose exec -T postgres pg_restore --list "/tmp/$dump")
if ($index.Count -eq 0) { throw 'Không đọc được danh mục dump.' }
Invoke-PolishCompose cp "postgres:/tmp/$dump" ".data/$dump"
if ((Get-Item -LiteralPath ".data/$dump").Length -le 0) { throw 'File dump rỗng.' }
Get-Item -LiteralPath ".data/$dump" | Select-Object FullName,Length
```

## 2. Cập nhật nhánh

Dán **nguyên khối** sau khi có dump hợp lệ. Kết quả mong đợi là HEAD khớp SHA vừa fetch.

```powershell
git fetch origin "refs/heads/$branch"
if ($LASTEXITCODE -ne 0) { throw 'Fetch thất bại.' }
$polish = git rev-parse FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được SHA.' }
git merge --ff-only $polish
if ($LASTEXITCODE -ne 0 -or (git rev-parse HEAD) -ne $polish) {
    throw 'Nhánh cục bộ lệch lịch sử. Dừng để kiểm tra.'
}
git log -1 --oneline
```

## 3. Build và kiểm tra

Dán **nguyên khối**. Build xong mới thay container ứng dụng. Kết quả dự kiến là backend `UP`, Flyway V1–V23 và giao diện HTTP 200. Nếu cổng đã được tùy chỉnh, dùng URL cục bộ tương ứng.

```powershell
Invoke-PolishCompose build backend frontend
Invoke-PolishCompose up -d --no-deps --no-build backend
$health = $null
for ($i = 0; $i -lt 60; $i++) {
    try { $health = Invoke-RestMethod 'http://localhost:8080/actuator/health' -TimeoutSec 3 } catch {}
    if ($health.status -eq 'UP') { break }
    Start-Sleep -Seconds 2
}
if ($health.status -ne 'UP') { throw 'Backend chưa UP.' }
$versions = @(Invoke-PolishCompose exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT version FROM flyway_schema_history WHERE success ORDER BY version::integer')
if (($versions -join ',') -ne ((1..23) -join ',')) { throw 'Kiểm tra Flyway V1 đến V23.' }
Invoke-PolishCompose up -d --no-deps --no-build frontend
$web = Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 10
if ($web.StatusCode -ne 200) { throw 'Frontend chưa sẵn sàng.' }
```

Nếu lỗi, xem `Invoke-PolishCompose logs --tail 100 backend frontend postgres camunda` và giữ nguyên volume trong lúc xử lý.

## 4. Preview, Apply và Verify thiết bị

Dán **nguyên khối** để chép công cụ và xem Preview. Dự kiến `listed_rooms = 105` với danh mục nguồn đầy đủ. Đối chiếu số phòng theo cấu hình lớp học, hội trường, Lab và phòng chức năng, số phòng được bảo vệ và dòng chuẩn sẽ thêm. Preview kết thúc bằng `ROLLBACK`.

```powershell
Invoke-PolishCompose cp tools/demo/sql/setup_equipment.sql postgres:/tmp/studenthub-polish-equipment.sql
function Invoke-PolishEquipment {
    param([Parameter(Mandatory)][ValidateSet('Preview','Apply','Verify')][string]$Mode)
    Invoke-PolishCompose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v "mode=$Mode" -U studenthub -d studenthub -f /tmp/studenthub-polish-equipment.sql
}
Invoke-PolishEquipment Preview
```

Khi đã xác nhận Preview, chạy **từng dòng**. Apply phải báo `COMMIT`. Verify báo `entries_in_plan = 0`; chạy Apply lại trên cùng dữ liệu thêm 0 dòng. Nếu `rooms_without_catalog` khác 0 sau Verify, PĐT cần xem lại các phòng được bảo vệ hoặc danh mục nguồn. Kết quả kiểm kê và danh mục chuẩn đã quản lý giữ quyền ưu tiên. Dashboard **105 / 105 / 0 / 0** áp dụng khi toàn bộ danh mục đủ và chưa có sự cố hoặc bản ghi cần xác minh. Phòng khởi tạo vẫn hiển thị **Chưa kiểm kê**.

```powershell
Invoke-PolishEquipment Apply
Invoke-PolishEquipment Verify
```

## 5. Nghiệm thu tại website chính

- Đăng nhập qua các popup bằng email và mật khẩu. Thử sinh viên, CVHT, chủ nhiệm CLB, PĐT, nhân viên và giảng viên nghiên cứu. Đăng xuất rồi nhấn ô email hoặc mũi tên để mở gợi ý. Chrome/Edge lưu và tự điền mật khẩu theo cấu hình Password Manager. Dùng liên kết xác nhận hiện hành của một hồ sơ đủ quyền để kiểm tra đường dẫn.
- Sinh viên chọn một phòng có danh mục đầy đủ và mở **Bao gồm**. Ở PĐT hoặc nhân viên, đối chiếu số liệu và thời điểm kiểm kê. PĐT chỉnh danh mục chuẩn, nhân viên lưu kiểm kê trong đúng phạm vi thao tác.
- Nhân viên mở **Trả phòng → Đã hoàn tất**, tìm theo mã hoặc phòng. Mở `MINHHOA-P4-01`, `MINHHOA-P4-02`, `MINHHOA-P4-03` và một hồ sơ thường. Xem biên bản, gia hạn/sự cố nếu có, ảnh cùng kết quả trả. Dùng bộ lọc ngày, phòng và trạng thái ở **Sử dụng phòng và xử lý sự cố** để tìm lại phiên đã kết thúc. Các hồ sơ lịch sử dùng để tra cứu.
- Dataset K67–K70 hiện có gồm 9.685 sinh viên, 164 lớp, 164 phân công, 15 GVCN. Bản này không chạy công cụ nhập học vụ. Website chính đủ để nghiệm thu các thay đổi.

## 6. Ảnh kiểm thử Cloud

Maven đạt 54/54, frontend 14/14 và REST P1 20/20 trong giờ làm việc giả lập, thêm 7/7 ngoài giờ theo đồng hồ thật. Camunda P1–P4, email qua SMTP cục bộ, phiên đăng nhập và bảng hồ sơ đã được xác minh trên QA cô lập. Bộ 105 phòng tổng hợp sạch có đủ 105 phòng ở trạng thái đầy đủ. Kiểm kê và danh mục đã quản lý được bảo toàn khi chạy lại.

Ảnh được chụp với tài khoản, phòng và hồ sơ QA tổng hợp. Dashboard trong ảnh có thêm các phòng hồi quy cục bộ. Kết quả thực tế trên Windows phụ thuộc danh mục và các lượt kiểm kê đã lưu.

- [Đăng nhập và gợi ý desktop](../images/final-polish/suggestions-1440.webp) và [mobile](../images/final-polish/suggestions-390.webp)
- [Thiết bị trong bộ chọn phòng sinh viên](../images/final-polish/room-picker.webp)
- [Thiết bị PĐT](../images/final-polish/equipment.webp) và [kiểm kê nhân viên trên mobile](../images/final-polish/equipment-mobile.webp)
- [Bảng tra cứu hồ sơ đã trả](../images/final-polish/return-list.webp), [chi tiết hồ sơ](../images/final-polish/return-detail.webp) và [chi tiết mobile](../images/final-polish/return-detail-mobile.webp)
