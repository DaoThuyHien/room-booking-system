# StudentHub Demo · FINAL ACCOUNT & WORKFLOW trên Windows

Với danh mục snapshot v6 K67–K70, dùng [quy trình dọn danh mục và cấp tài khoản mới](../deployment/DIRECTORY-CLEANUP-WINDOWS.md). Nếu đã cấp tài khoản, dùng [quy trình kích hoạt V26](../deployment/ACCOUNT-ACTIVATION-WINDOWS.md). Phần cấp bằng master key bên dưới là tài liệu lịch sử của V25.

Chạy PowerShell trong checkout `kimanh15/room-booking-system` của website chính. Dùng cùng một cửa sổ cho các khối lệnh. Xác nhận bản sao lưu trước khi cập nhật. Website, Nginx và Dev Tunnels tiếp tục dùng `localhost:5173`.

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
$dump = 'studenthub-before-account-workflow-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
Invoke-StudentHub exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
$index = @(Invoke-StudentHub exec -T postgres pg_restore --list "/tmp/$dump")
if ($index.Count -eq 0) { throw 'Dump không có danh mục đọc được.' }
Invoke-StudentHub cp "postgres:/tmp/$dump" ".data/$dump"
$backup = (Get-Item -LiteralPath ".data/$dump").FullName
if ((Get-Item -LiteralPath $backup).Length -le 0) { throw 'Dump rỗng.' }
$backup
```

## 2. Cập nhật và build ứng dụng

Dán **nguyên khối** sau khi đã sao lưu. Chờ backend `UP`, đủ V1–V25 và frontend HTTP 200. Nếu lỗi dùng `Invoke-StudentHub logs --tail 100 backend postgres camunda frontend` để xem lỗi đầu tiên trước khi thử lại.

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
if (($versions -join ',') -ne ((1..25) -join ',')) { throw 'Kiểm tra Flyway V1 đến V25.' }
Invoke-StudentHub up -d --no-deps --no-build frontend
if ((Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 10).StatusCode -ne 200) {
    throw 'Frontend chưa trả HTTP 200.'
}
```

## 3. Gmail nhận thử nghiệm

Trong `.env` cục bộ, đặt `SMTP_TEST_RECIPIENT` thành duy nhất một địa chỉ `@gmail.com` của chủ hệ thống. Có thể dùng cấu hình cũ `SMTP_ALLOWED_RECIPIENTS` nếu giá trị chỉ chứa đúng một Gmail. Giữ nguyên `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` và `BASE_URL`/ `PUBLIC_URL` đang sử dụng. Gmail dùng SMTP xác thực và STARTTLS ở cổng 587 như hiện tại. Nếu chưa có Gmail hợp lệ, để `EMAIL_MODE=OUTBOX` cho tới khi cấu hình xong.

Sau khi sửa `.env`, chạy `Invoke-StudentHub up -d --no-deps --no-build backend` và kiểm tra actuator `UP` theo khối trên. Trong OUTBOX, thông tin người nhận nghiệp vụ vẫn dùng tài khoản tương ứng. To và SMTP envelope của thư gửi ra chỉ dùng Gmail đã cấu hình. Liên kết xác nhận kiểm tra tài khoản, hồ sơ, hạn sử dụng và tình trạng token như trước. Thư cũ đã gửi không được gửi lại.

## 4. Preview, Apply và Verify tài khoản

Chạy hàm dưới đây trong cùng cửa sổ PowerShell. **Preview** và **Verify** chỉ đọc. **Apply** tạo tài khoản và tuyến lớp còn thiếu theo một transaction. Tài khoản, liên kết và mật khẩu đã tạo được giữ khi chạy lại. Báo cáo xung đột dùng định danh hồ sơ gốc, vì vậy chỉ kiểm tra trên máy chủ quản. Nếu có xung đột, xác minh nguồn dữ liệu và tài khoản cũ trước khi chạy Apply.

```powershell
function Invoke-DirectoryAccounts {
    param(
        [Parameter(Mandatory)][ValidateSet('Preview','Apply','Verify')][string]$Mode,
        [Security.SecureString]$MasterKey
    )
    $cli = @('exec','-T','backend','java',
        '-Dloader.main=vn.edu.uet.booking.DirectoryAccountTool','-cp','/app/app.jar',
        'org.springframework.boot.loader.launch.PropertiesLauncher',$Mode)
    if ($Mode -ne 'Apply') {
        Invoke-StudentHub @cli
        return
    }
    if (!$MasterKey) { throw 'Cần khóa ngẫu nhiên 32 byte từ kho mật khẩu của chủ hệ thống.' }
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($MasterKey)
    try {
        [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) | & docker compose -p studenthub-p1 @cli
        if ($LASTEXITCODE -ne 0) { throw 'Apply tài khoản thất bại.' }
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    }
}

Invoke-DirectoryAccounts Preview
$directoryKey = Read-Host 'Khóa ngẫu nhiên 32 byte, dạng 64 ký tự hex' -AsSecureString
Invoke-DirectoryAccounts Apply -MasterKey $directoryKey
Invoke-DirectoryAccounts Verify
```

Tạo khóa một lần bằng trình quản lý mật khẩu hoặc chạy khối PowerShell sau riêng tư và cất kết quả vào kho bí mật của chủ hệ thống.

```powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$keyBytes = New-Object byte[] 32
try {
    $rng.GetBytes($keyBytes)
    [BitConverter]::ToString($keyBytes).Replace('-','').ToLowerInvariant()
} finally {
    [Array]::Clear($keyBytes, 0, $keyBytes.Length)
    $rng.Dispose()
}
```

Apply mất thời gian vì mỗi tài khoản được băm BCrypt. Verify báo số lượng thực của cả hai danh mục, liên kết hợp lệ, tổng số người dùng và phân công lớp. Nếu đủ 9.685 sinh viên, 251 giảng viên và 6 tài khoản cũ, tổng dự kiến là **9.942**. Hồ sơ minh họa đánh dấu `is_demo` tiếp tục dùng tài khoản đã có. Giảng viên có một tài khoản theo `teacher_key`, dù có nhiều phân công. Nhóm/Lab và CLB tiếp tục dùng phân công và quyền đại diện hiện có. Lớp thiếu GVCN được đếm trong Verify và cần đối chiếu dữ liệu học vụ trước khi dùng đăng ký theo lớp.

### Đăng nhập từ danh mục

Từ MSSV giữ nguyên số 0 đầu hoặc từ phần trước `@` của email giảng viên, nối `.demo@vnu.edu.vn`. Trên website qua Dev Tunnels Anonymous, cấp từng mật khẩu mạnh cho người dùng được phép bằng kênh riêng. Khóa chủ chỉ dành cho người quản trị. Đoạn dưới lấy mật khẩu ban đầu cho đúng một tài khoản từ cùng khóa đã dùng lúc Apply. Mật khẩu do chủ hệ thống đã thay đổi vẫn được giữ nguyên.

```powershell
$login = (Read-Host 'Email đăng nhập .demo').Trim().ToLowerInvariant()
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($directoryKey)
$hmac = New-Object Security.Cryptography.HMACSHA256
try {
    $hex = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    if ($hex -notmatch '^[0-9a-fA-F]{64}$') { throw 'Khóa phải có 64 ký tự hex.' }
    $bytes = [byte[]](0..31 | ForEach-Object { [Convert]::ToByte($hex.Substring($_ * 2, 2), 16) })
    $hmac.Key = $bytes
    $context = [Text.Encoding]::UTF8.GetBytes("studenthub-directory-v1`n$login")
    [Convert]::ToBase64String($hmac.ComputeHash($context)).TrimEnd('=').Replace('+','-').Replace('/','_')
} finally {
    if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
    $hmac.Dispose()
    $hex = $null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
```

Dùng quy tắc mật khẩu MSSV hoặc phần đầu email **chỉ trên database QA cô lập và dữ liệu tổng hợp**. Trong container QA dùng cùng lệnh Java với cờ `--controlled-demo` và đặt `CONTROLLED_DIRECTORY_PASSWORDS=true` riêng cho backend QA. Tool và backend kiểm tra tên database QA. Website chính dùng mật khẩu mạnh và giữ một màn hình đăng nhập StudentHub.

## 5. Nghiệm thu và mở lại link chia sẻ

1. Đăng nhập một sinh viên trong danh mục. Đối chiếu MSSV, lớp, ngành và người xác nhận được tự điền khi đăng ký theo lớp. Kiểm tra đúng phạm vi đơn của tài khoản.
2. Đăng nhập một giảng viên có phân công và một giảng viên chưa được phân công. Đối chiếu hồ sơ được giao và danh sách trống. Với người phụ trách lớp và Lab, kiểm tra hai loại yêu cầu cùng vào đúng một tài khoản. Đăng nhập lại sáu tài khoản demo cũ.
3. Tạo một đơn thử được phép gửi email. Đối chiếu tên người nhận nghiệp vụ trong tiêu đề và lời chào, To đến Gmail tập trung, và xác nhận chỉ mở được bằng tài khoản được giao. Kiểm tra một email từ chối hoặc quá hạn mới. Dùng dữ liệu tổng hợp nếu email chứa thông tin hồ sơ.
4. Hủy lần lượt một đơn chờ xác nhận, chờ PĐT và một đơn duyệt còn trước cửa sổ nhận phòng. Popup có hai nút và chỉ xác nhận. Kiểm tra lượt đã đến giờ hoặc đã bàn giao không bị hủy. Với đơn nhiều lượt, đối chiếu trạng thái từng lượt, lịch còn hiệu lực, email một lần theo kết quả và nút **Điều chỉnh**.
5. Xác nhận website trả HTTP 200 ở `localhost:5173`. Khi tunnel cũ đang chạy, dùng TinyURL hiện tại. Nếu cần bật lại tunnel đã tạm dừng và dùng CLI Microsoft, mở cửa sổ PowerShell riêng và chạy các lệnh sau với ID cũ.

```powershell
devtunnel list
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được danh sách Dev Tunnels.' }
$tunnelId = Read-Host 'ID tunnel đang dùng với TinyURL'
devtunnel show $tunnelId
if ($LASTEXITCODE -ne 0) { throw 'Không tìm được tunnel hiện có.' }
# Xác nhận cổng 5173 và quyền Anonymous hiện có rồi host chính tunnel này.
devtunnel host $tunnelId
```

Mở TinyURL hiện tại trong cửa sổ riêng tư và bấm **Continue** nếu Microsoft hiển thị cảnh báo. Sau đó kiểm tra đăng nhập một lần trên StudentHub.

## 6. Kết quả QA và ảnh

QA dùng 9.685 sinh viên và 251 giảng viên tổng hợp. Preview, Apply và Verify đối chiếu 9.942 tài khoản tính cả sáu tài khoản demo hiện có. Apply lặp lại tạo thêm 0 tài khoản. Kiểm thử riêng chế độ mật khẩu mạnh và trường hợp email gốc trùng định danh. Production dùng BCrypt cost 12. Chế độ mật khẩu dựa trên định danh chỉ dùng trong QA cô lập.

Maven 57/57, frontend 19/19, production build, REST P1 20/20 trong giờ làm việc mô phỏng và sáu kịch bản Camunda P1–P4 đạt. Chromium desktop/mobile kiểm tra hồ sơ danh mục, popup hủy và các giao diện vai trò. SMTP sink kiểm tra đích nhận tập trung, tiêu đề và nội dung, token đúng tài khoản, quá hạn xác nhận/xét duyệt, hủy đúng một lần và dừng khi thiếu đích nhận hợp lệ.

- [Hồ sơ sinh viên từ danh mục](../images/final-account-workflow/ho-so-sinh-vien-desktop.webp) và [hồ sơ giảng viên](../images/final-account-workflow/ho-so-giang-vien-desktop.webp)
- [Popup hủy yêu cầu trên mobile](../images/final-account-workflow/xac-nhan-huy-mobile.webp)
- [Card sinh viên đã hủy](../images/final-account-workflow/sinh-vien-da-huy-mobile.webp)
- [Trạng thái trong chi tiết PĐT](../images/final-account-workflow/pdt-da-huy-desktop.webp)
- [HTML email hủy thu tại SMTP sink](../images/final-account-workflow/email-huy.webp)
