# StudentHub Demo · Dọn danh mục v6 và cấp tài khoản trên Windows

Nếu đã hoàn tất cleanup và cấp tài khoản trên Windows, dùng [bản cập nhật kích hoạt V26](ACCOUNT-ACTIVATION-WINDOWS.md). Với danh mục đã cấp đủ tài khoản, thực hiện quy trình kích hoạt theo bản V26.

Chạy PowerShell trong checkout `DaoThuyHien/room-booking-system` của website chính. Dùng cùng một cửa sổ cho các khối lệnh. Xác nhận bản sao lưu trước khi cập nhật. Website, Nginx và Dev Tunnels tiếp tục dùng `localhost:5173`.

## 1. Kiểm tra và sao lưu

Dán **nguyên khối**. Chỉ tiếp tục khi thấy đúng project, nhánh và bản sao lưu có thể liệt kê bằng `pg_restore`.

```powershell
$ErrorActionPreference = 'Stop'
$branch = 'main'
function Invoke-StudentHub {
    & docker compose -p studenthub-p1 @args
    if ($LASTEXITCODE -ne 0) { throw "Compose studenthub-p1 lỗi ($LASTEXITCODE)." }
}
$remote = git remote get-url origin
if ($LASTEXITCODE -ne 0 -or $remote -notmatch '^((https://|ssh://git@)github\.com/|git@github\.com:)DaoThuyHien/room-booking-system(\.git)?/?$') {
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
$dump = 'studenthub-before-directory-cleanup-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
Invoke-StudentHub exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
$index = @(Invoke-StudentHub exec -T postgres pg_restore --list "/tmp/$dump")
if ($index.Count -eq 0) { throw 'Dump không có danh mục đọc được.' }
Invoke-StudentHub cp "postgres:/tmp/$dump" ".data/$dump"
$backup = (Get-Item -LiteralPath ".data/$dump").FullName
if ((Get-Item -LiteralPath $backup).Length -le 0) { throw 'Dump rỗng.' }
$backup
```

## 2. Cập nhật và build ứng dụng

Dán **nguyên khối** sau khi đã sao lưu. Chờ backend `UP`, đủ V1–V26 và frontend HTTP 200. Nếu lỗi dùng `Invoke-StudentHub logs --tail 100 backend postgres camunda frontend` để xem lỗi đầu tiên trước khi thử lại.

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
if (($versions -join ',') -ne ((1..26) -join ',')) { throw 'Kiểm tra Flyway V1 đến V26.' }
Invoke-StudentHub up -d --no-deps --no-build frontend
if ((Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 10).StatusCode -ne 200) {
    throw 'Frontend chưa trả HTTP 200.'
}
```

## 3. Cleanup Preview, Apply và Verify

Dùng thư mục snapshot v6 đã đối soát trên Windows. Cần `students_final_v6.csv`, `class_reconciliation.csv` và `class_advisors_2026_2027_source.csv`. Các tệp nguồn và bản sao lưu ở ngoài Git. Cleanup kiểm tra lớp, sinh viên và phân công bằng ba tệp này. Công cụ dừng nếu có sai lệch với danh mục đang dùng hoặc cấu trúc khóa ngoại chưa được rà soát.

```powershell
$dataDir = Join-Path $PWD '.data/studenthub_academic_k67_k70'
$cleanup = '.\tools\academic_directory\cleanup_v6.py'
$preview = python $cleanup Preview --data-dir $dataDir
if ($LASTEXITCODE -ne 0) { throw 'Preview không hợp lệ. Đối chiếu snapshot và database.' }
$plan = $preview | ConvertFrom-Json
$plan
```

Đối chiếu 9.685 sinh viên, 164 lớp và 164 phân công. Với trạng thái đã nêu, số dư trước khi xét lịch sử là 4.361 sinh viên và 56 lớp. Các trường `*_retained` đếm bản ghi được giữ vì tài khoản, tuyến nghiệp vụ, học viên còn liên kết hoặc lịch sử đặt phòng. Nếu kế hoạch khác số dự kiến, đối chiếu các trường `*_mismatches`, `unclassified_*`, `*_to_delete` và `*_retained` trước khi duyệt.

```powershell
$reviewed = Read-Host 'Nhập plan_id của bản Preview đã xem'
if ($reviewed -ne $plan.plan_id) { throw 'Mã duyệt khác Preview.' }
python $cleanup Apply --data-dir $dataDir --backup $backup --reviewed-plan $reviewed
if ($LASTEXITCODE -ne 0) { throw 'Cleanup thất bại. Kiểm tra và chạy lại Preview.' }
python $cleanup Verify --data-dir $dataDir
if ($LASTEXITCODE -ne 0) { throw 'Verify cleanup chưa đạt.' }
```

Apply đọc TOC và kiểm tra toàn bộ archive custom của database `studenthub` trước khi mở giao dịch xóa. Kế hoạch được tính lại và phải khớp mã đã duyệt. Verify đạt khi không còn bản ghi dư có thể xóa. Giữ riêng các bản ghi còn liên kết và giữ nguyên trạng thái ngoài phạm vi của chúng.

## 4. Cấp tài khoản

Bỏ qua mục này nếu Windows đã cấp đủ tài khoản. Với lần cấp ban đầu trên V26, công cụ tạo tài khoản ở trạng thái khóa. Dùng hướng dẫn kích hoạt sau khi hoàn tất Verify.

```powershell
function Invoke-DirectoryAccounts {
    param([Parameter(Mandatory)][ValidateSet('Preview','Apply','Verify')][string]$Mode)
    Invoke-StudentHub exec -T backend java '-Dloader.main=vn.edu.uet.booking.DirectoryAccountTool' '-cp' '/app/app.jar' 'org.springframework.boot.loader.launch.PropertiesLauncher' $Mode
}

Invoke-DirectoryAccounts Preview
Invoke-DirectoryAccounts Apply
Invoke-DirectoryAccounts Verify
```

Preview dự kiến báo 9.685 sinh viên trong phạm vi và 251 giảng viên trong danh mục, trong đó 112 có trạng thái `EMAIL_MISSING`. Dự kiến tạo 9.824 tài khoản mới và tổng cộng 9.831 nếu bảy tài khoản cũ đều giữ nguyên và chưa có tài khoản nguồn liên kết. Công cụ giữ giảng viên thiếu email trong danh mục, in mã lớp cần xử lý nếu thiếu người xác nhận hợp lệ và giữ nguyên lỗi chặn đối với email sai định dạng hoặc xung đột. Lần Apply thứ hai phải báo `Committed accounts=0 class_routes=0`.

### Đối chiếu tài khoản giảng viên chỉ định

Nhập mã giảng viên đã xác nhận trên máy người dùng. Nhập họ tên và email nguồn đã xác nhận trên Windows. Truy vấn chỉ in kết quả đối chiếu, gồm email đăng nhập suy ra từ email nguồn.

```powershell
$teacherKey = Read-Host 'Mã giảng viên cần xác minh'
if ($teacherKey -notmatch '^[A-Za-z0-9_-]{1,64}$') { throw 'Mã giảng viên sai định dạng.' }
$sourceName = Read-Host 'Họ tên trong danh mục nguồn'
$sourceEmail = (Read-Host 'Email nguồn đã xác nhận').Trim().ToLowerInvariant()
$check = @'
SELECT teacher_key, (t.full_name = :'source_name') AS name_matches,
       (lower(trim(t.email)) = :'source_email') AS source_email_matches,
       (u.email = lower(split_part(trim(t.email),'@',1)) || '.demo@vnu.edu.vn'
         AND u.role='ADVISOR' AND u.active) AS login_matches
FROM academic_teachers t
LEFT JOIN academic_teacher_accounts a USING (teacher_key)
LEFT JOIN users u ON u.id=a.user_id
WHERE t.teacher_key=:'teacher_key';
'@
$check | & docker compose -p studenthub-p1 exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub -v "teacher_key=$teacherKey" -v "source_name=$sourceName" -v "source_email=$sourceEmail"
if ($LASTEXITCODE -ne 0) { throw 'Không kiểm tra được giảng viên.' }
```

[Kích hoạt tài khoản thử](ACCOUNT-ACTIVATION-WINDOWS.md), rồi đăng nhập tại `localhost:5173` bằng tài khoản sinh viên và giảng viên, đối chiếu lớp/GVCN điền sẵn và quyền xem hồ sơ. Kiểm tra một đơn thử, luồng xác nhận, SMTP tập trung và hủy đơn trước cửa sổ nhận phòng. Dùng Dev Tunnels/TinyURL hiện có để mở website công khai và kiểm tra đăng nhập bằng mật khẩu mạnh. Compose giữ cổng 5173.

## 5. Kết quả QA

Trên danh mục tổng hợp khớp quy mô Windows, cleanup đã xóa 4.361 sinh viên, 56 lớp và 56 phân công dư khi không có liên kết. Một bộ kiểm thử riêng giữ nguyên sinh viên, lớp, phân công và đơn có lịch sử. Đã kiểm tra kế hoạch cũ, rollback, khóa ngoại chưa biết và bản sao lưu bị cắt.

Apply tạo 9.824 tài khoản, tổng cộng 9.831, với 164 tuyến lớp. Verify giữ 112 giảng viên thiếu email trong danh mục. Apply lần hai tạo thêm 0 tài khoản và 0 tuyến. Maven 57/57, frontend 19/19, production build, REST P1 20/20, sáu kịch bản Camunda P1–P4 và SMTP sink đạt.
