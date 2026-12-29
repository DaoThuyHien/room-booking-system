# Kích hoạt tài khoản StudentHub trên Windows

Flyway V26 khóa tài khoản được cấp từ danh mục nguồn, thay hash cũ bằng hash vô hiệu và xóa phiên của các tài khoản đó. Bảy tài khoản cũ, hồ sơ học vụ, tuyến xác nhận, đơn và lịch sử tiếp tục dùng dữ liệu hiện có.

## 1. Cập nhật backend

Trong checkout `DaoThuyHien/room-booking-system`, dùng [khối kiểm tra Git, Compose và sao lưu](DIRECTORY-CLEANUP-WINDOWS.md#1-kiểm-tra-và-sao-lưu). Giữ cùng cửa sổ PowerShell để sử dụng hàm `Invoke-StudentHub` và biến `$branch`. Giữ bản sao lưu ở nơi riêng tư vì bản này chứa hash đã bị thu hồi trong V26.

```powershell
git fetch origin "refs/heads/$branch"
if ($LASTEXITCODE -ne 0) { throw 'Fetch thất bại.' }
$release = git rev-parse FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được SHA.' }
git merge --ff-only $release
if ($LASTEXITCODE -ne 0 -or (git rev-parse HEAD) -ne $release) { throw 'Chưa cập nhật được nhánh.' }

Invoke-StudentHub build backend
Invoke-StudentHub up -d --no-deps --no-build backend
$health = $null
for ($i = 0; $i -lt 60; $i++) {
    try { $health = Invoke-RestMethod 'http://localhost:8080/actuator/health' -TimeoutSec 3 } catch {}
    if ($health.status -eq 'UP') { break }
    Start-Sleep -Seconds 2
}
if ($health.status -ne 'UP') { throw 'Backend chưa UP.' }
$versions = @(Invoke-StudentHub exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT version FROM flyway_schema_history WHERE success ORDER BY version::integer')
if (($versions -join ',') -ne ((1..26) -join ',')) { throw 'Cần đủ Flyway V1 đến V26.' }
Invoke-StudentHub exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT count(*) FILTER (WHERE a.user_id IS NOT NULL AND NOT u.directory_login_enabled) AS source_locked, count(*) FILTER (WHERE a.user_id IS NULL AND u.directory_login_enabled) AS legacy_login_enabled FROM users u LEFT JOIN source_directory_accounts a ON a.user_id=u.id'
```

Ngay sau migration, đối chiếu `source_locked = 9824` và `legacy_login_enabled = 7`. Cổng website 5173 và cấu hình tunnel tiếp tục dùng giá trị đang có.

## 2. Kích hoạt ba tài khoản được chỉ định

Dùng cách này cho website chia sẻ công khai. Để `CONTROLLED_DIRECTORY_PASSWORDS=false` trong cấu hình backend. Tạo từng mật khẩu mới khác nhau bằng trình quản lý mật khẩu. Công cụ nhận 20–72 ký tự ASCII in được, có ít nhất ba nhóm ký tự. Dùng kênh riêng để chuyển mật khẩu cho người được phép.

```powershell
$accounts = '.\tools\academic_directory\account-activation.ps1'
$targets = @(
    (Read-Host 'Email đăng nhập của sinh viên thứ nhất'),
    (Read-Host 'Email đăng nhập của sinh viên thứ hai'),
    (Read-Host 'Email đăng nhập của giảng viên')
)
foreach ($identity in $targets) {
    & $accounts -Mode Status -Identity $identity
    & $accounts -Mode Activate -Identity $identity
    & $accounts -Mode Status -Identity $identity
}
```

Nhập đúng ba email chủ hệ thống đã chỉ định. Kiểm tra `login=ENABLED`, `controlled_password=false`, hai tài khoản `STUDENT` và một tài khoản `ADVISOR`.

```powershell
& $accounts -Mode Status -Identity (Read-Host 'Email đăng nhập hoặc MSSV')
& $accounts -Mode Lock -Identity (Read-Host 'Email đăng nhập hoặc MSSV cần khóa')
& $accounts -Mode ResetPassword -Identity (Read-Host 'Email đăng nhập hoặc MSSV cần đặt lại mật khẩu')
```

`Lock` thu hồi phiên đang có. `ResetPassword` cũng thu hồi phiên nhưng giữ trạng thái khóa hoặc mở hiện tại. `Activate` đặt mật khẩu mới, bật đăng nhập và thu hồi phiên cũ của đúng tài khoản. Công cụ nhận mật khẩu qua stdin từ ô nhập ẩn. Sau 5 lần đăng nhập sai với một tài khoản trong cửa sổ 15 phút, lần tiếp theo trả HTTP 429. Kích hoạt, khóa hoặc đặt lại mật khẩu xóa bộ đếm của tài khoản.

## 3. Mật khẩu mặc định cho demo nội bộ

Trước khi bật chế độ này, giới hạn truy cập ở tầng Dev Tunnels hoặc tạm dừng host tunnel hiện tại. Giữ ID tunnel và TinyURL. Đặt `CONTROLLED_DIRECTORY_PASSWORDS=true` trong `.env` rồi chạy `Invoke-StudentHub up -d --no-deps --no-build backend`.

```powershell
& $accounts -Mode Activate -Identity (Read-Host 'Email đăng nhập hoặc MSSV') -LocalDefault
& $accounts -Mode ResetPassword -Identity (Read-Host 'Email đăng nhập hoặc MSSV') -LocalDefault
```

Mật khẩu sinh viên là MSSV giữ nguyên số 0 đầu. Mật khẩu giảng viên là phần trước dấu `@` của email nguồn, giữ nguyên chữ hoa/thường và dừng trước dấu `@`. Đăng nhập trực tiếp trên StudentHub, không có bước đổi mật khẩu lần đầu. Trước khi mở lại truy cập Anonymous, khóa hoặc đặt mật khẩu mạnh cho tài khoản demo vừa mở, đặt cờ về `false` và chạy lại lệnh cập nhật backend. Khi cờ tắt, backend từ chối mật khẩu và phiên thuộc chế độ này.

## 4. Nghiệm thu

1. Kiểm tra một tài khoản nguồn chưa kích hoạt và một tài khoản cũ.
2. Đăng nhập thử ba tài khoản vừa kích hoạt. Đối chiếu họ tên, vai trò và hồ sơ được giao.
3. Trên tài khoản thử, khóa khi đang đăng nhập và tải lại trang để kiểm tra phiên bị thu hồi. Kích hoạt lại bằng mật khẩu mới.
4. Thử đăng nhập sai và đối chiếu giới hạn. Dùng tài khoản thử để tránh làm gián đoạn ba tài khoản cần sử dụng.

QA đã nâng cấp bản V25 có 9.831 tài khoản. V26 khóa 9.824 tài khoản nguồn và thu hồi phiên cũ của chúng; thông tin đăng nhập 7 tài khoản cũ khớp trước và sau nâng cấp. Đã kiểm tra mật khẩu mạnh, mật khẩu mặc định, giới hạn đăng nhập sai đồng thời và việc tắt cờ chế độ nội bộ trên backend đang chạy.
