# StudentHub Demo · FINAL REFINEMENT trên Windows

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
$dump = 'studenthub-before-v24-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
Invoke-StudentHub exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
$index = @(Invoke-StudentHub exec -T postgres pg_restore --list "/tmp/$dump")
if ($index.Count -eq 0) { throw 'Dump không có danh mục đọc được.' }
Invoke-StudentHub cp "postgres:/tmp/$dump" ".data/$dump"
$backup = (Get-Item -LiteralPath ".data/$dump").FullName
if ((Get-Item -LiteralPath $backup).Length -le 0) { throw 'Dump rỗng.' }
$backup
```

## 2. Cập nhật và build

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

## 3. Ba hồ sơ mẫu

Preview yêu cầu có ba hồ sơ hiện có và phòng 107-A với danh mục thiết bị gồm micro. Tool giữ lại các mã `MINHHOA-P4-01`, `MINHHOA-P4-02`, `MINHHOA-P4-03` để liên kết cũ hoạt động. Dữ liệu lịch của ba mẫu dùng cho tra cứu và không chiếm phòng. Quá trình cập nhật chỉ tác động ba hồ sơ có metadata mẫu và lưu snapshot thiết bị riêng cho chúng.

Chạy từng dòng, đọc Preview trước Apply. Nếu chưa có ảnh được phép sử dụng, chạy như dưới đây để giữ ảnh sơ đồ cũ kèm chú thích nguồn. Verify phải báo `VERIFIED`.

```powershell
.\tools\demo\p4-history-refinement.ps1 -Action Preview
.\tools\demo\p4-history-refinement.ps1 -Action Apply -BackupPath $backup
.\tools\demo\p4-history-refinement.ps1 -Action Verify
```

Có thể dùng ảnh chụp phòng học tại cơ sở B1 của Đại học Kinh tế TP.HCM, tác giả Tran Trong Nhan, theo giấy phép CC0 1.0. Ảnh chỉ là tham chiếu và hồ sơ hiển thị nguồn. Dùng các dòng dưới đây để tải trên Windows rồi xem Preview trước Apply. Nếu dùng ảnh khác, thay đường dẫn và nguồn bằng thông tin đã xác minh. [Nguồn ảnh và giấy phép](https://commons.wikimedia.org/wiki/File:Classroom_at_University_of_Economics_Ho_Chi_Minh_City_(UEH).jpg)

```powershell
$photo = '.data\anh-phong-hoc-ueh.jpg'
$photoUrl = 'https://upload.wikimedia.org/wikipedia/commons/c/c1/Classroom_at_University_of_Economics_Ho_Chi_Minh_City_%28UEH%29.jpg'
Invoke-WebRequest -UseBasicParsing -Uri $photoUrl -OutFile $photo
if ((Get-FileHash -LiteralPath $photo -Algorithm SHA1).Hash -ne 'A1D4229A00A92F1943B69044EDD8122949A16FE1') {
    throw 'Tệp không khớp ảnh gốc Wikimedia Commons.'
}
$source = 'Tran Trong Nhan, phòng học UEH cơ sở B1, Wikimedia Commons, CC0 1.0. https://commons.wikimedia.org/wiki/File:Classroom_at_University_of_Economics_Ho_Chi_Minh_City_(UEH).jpg'
.\tools\demo\p4-history-refinement.ps1 -Action Preview -PhotoPath $photo -PhotoSource $source
.\tools\demo\p4-history-refinement.ps1 -Action Apply -BackupPath $backup -PhotoPath $photo -PhotoSource $source
.\tools\demo\p4-history-refinement.ps1 -Action Verify -PhotoPath $photo -PhotoSource $source
```

## 4. Nghiệm thu tại website chính

- Sinh viên và người xác nhận cấp 1 có phiên 30 phút. PĐT và nhân viên dùng phiên gia hạn theo hoạt động với cửa sổ tối đa 12 giờ, không có đồng hồ đếm ngược. Kiểm tra đăng xuất và liên kết email khi chưa đăng nhập, đang dùng tài khoản sai và đang dùng đúng tài khoản.
- PĐT mở Theo dõi bàn giao hoặc chi tiết yêu cầu đã duyệt. Kiểm tra popup hủy lịch, lý do, lịch còn lại và phản hồi của sinh viên. Lượt đã bàn giao tiếp tục dùng quy trình sự cố hoặc kết thúc sớm hiện hành.
- PĐT mở Quản lý thiết bị phòng. So sánh kiểm kê thực tế và cập nhật quản lý. Thử khóa phòng có lịch đã chốt, kiểm tra cảnh báo và mở khóa sau khi xử lý các điều kiện mất an toàn. Thời gian bảo trì dự kiến dùng để tham chiếu.
- Nhân viên và sinh viên mở ba hồ sơ mẫu tại 107-A ngày 24/11/2026. Lần lượt đối chiếu sinh hoạt lớp, thảo luận nhóm có gia hạn đến 11:20 và seminar có thay micro. Mở thumbnail ra ảnh lớn, kiểm tra toàn bộ thiết bị và tiến trình.
- Giữ danh mục học vụ, tài khoản và lịch thời khóa biểu đang dùng. Phiên bản này không có bước nhập lại học vụ hay lịch học.

## 5. Kiểm thử Cloud

Cloud dùng database QA cô lập và dữ liệu tổng hợp. Flyway V23 lên V24 thành công. Maven đạt 54/54, frontend 14/14, build production và REST P1 20/20. Camunda đã chạy P1–P4, gồm gia hạn, sự cố, nhiều phiên và hoàn tất trả phòng. QA đã kiểm tra hủy đua với bàn giao hoặc phê duyệt, hủy lượt còn lại sau khi lượt đầu hoàn tất, một thông báo/email mỗi lượt, nguồn kiểm kê và mở khóa an toàn. Chromium kiểm tra cả sáu tài khoản, cả ba tình huống mở link, gia hạn phiên vận hành, đăng xuất và hết hạn phiên. Preview/Apply/Verify hồ sơ mẫu chạy lại thành công, mỗi hồ sơ có tám thiết bị từ snapshot. Nguồn ảnh CC0 đã được xác minh trên Wikimedia Commons. Cloud trả lỗi 403 khi tải tệp nên phép thử thumbnail và popup dùng sơ đồ cũ với chú thích. Dùng bước Windows ở trên để thay ảnh tham chiếu và xác minh tệp.

- [Form sinh viên](../images/final-refinement/form-desktop.webp) và [popup đăng nhập mobile](../images/final-refinement/suggestions-390.webp)
- [Hủy lịch](../images/final-refinement/cancel-desktop.webp), [khóa phòng](../images/final-refinement/lock-desktop.webp) và [chỉnh thiết bị](../images/final-refinement/equipment-desktop.webp)
- [Hồ sơ gia hạn mobile](../images/final-refinement/extension-mobile.webp) và [popup minh chứng hiện có](../images/final-refinement/photo-mobile.webp)
