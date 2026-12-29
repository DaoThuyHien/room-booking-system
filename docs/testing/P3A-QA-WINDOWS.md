# P3A · Cập nhật StudentHub và thử P2/P3 trên Windows

Dùng PowerShell tại thư mục repository `room-booking-system`. Các lệnh Compose cần Docker Desktop chạy Linux containers và Compose v2.24.4 trở lên. Website chính dùng cấu hình hiện tại. Website thử mặc định mở ở `http://localhost:15203`, API thử ở `http://localhost:18203`, project `studenthub-p3a-qa-1` và hai volume theo tên project. Cơ sở dữ liệu thử dùng tài khoản và lịch tổng hợp, email đặt ở `OUTBOX`.

## Cập nhật website chính

Xem [hướng dẫn cho nhánh main](../../README.md) để chạy bản hiện tại. Các bước dưới đây mô tả môi trường kiểm thử P3A.

### 1. Sao lưu và kiểm tra nhánh

Xác nhận project Compose và database là của website chính. Các ví dụ dùng service `postgres`, tài khoản và database `studenthub` theo cấu hình mặc định. Thay thông số tương ứng nếu cấu hình cục bộ khác.

Dán **nguyên khối** dưới đây tại repository đang vận hành. Kết quả mong đợi là nhánh bàn giao được cập nhật nhanh và bản sao lưu đã kiểm tra nằm trong `.data`. Tiếp tục khi cả hai bước thành công. Khi có lỗi, dừng tại đó, giữ nguyên volume và kiểm tra nhánh, quyền đọc GitHub hoặc project Compose đang chạy.

```powershell
if (git status --porcelain) { throw 'Working tree còn thay đổi. Giữ lại trước khi cập nhật.' }
docker compose ps
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được dịch vụ Compose chính.' }
$dump = 'studenthub-before-v24-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
New-Item -ItemType Directory -Force .data | Out-Null
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw 'Sao lưu PostgreSQL thất bại.' }
docker compose exec -T postgres pg_restore --list "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được bản sao lưu.' }
docker compose cp "postgres:/tmp/$dump" ".data/$dump"
if ($LASTEXITCODE -ne 0 -or !(Test-Path ".data/$dump")) { throw 'Chưa sao chép được bản sao lưu.' }
$branch = 'main'
git fetch origin $branch
if ($LASTEXITCODE -ne 0) { throw 'Không fetch được nhánh bàn giao.' }
git switch $branch
if ($LASTEXITCODE -ne 0) { throw 'Không chuyển được nhánh bàn giao. Nếu chưa có nhánh, tạo tracking từ origin.' }
git merge --ff-only FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Nhánh cục bộ lệch lịch sử. Dừng để kiểm tra.' }
if ((git rev-parse HEAD) -ne (git rev-parse FETCH_HEAD)) { throw 'HEAD chưa khớp remote.' }
git log -1 --oneline
```

### 2. Build và kiểm tra dịch vụ

Dán **nguyên khối** sau khi bước 1 thành công. Kết quả mong đợi là backend báo `UP`, Flyway V1–V24 đều thành công và trang đăng nhập mở tại `http://localhost:5173`. Nếu cổng chính của bạn khác mặc định, thay URL kiểm tra tương ứng. Khi build lỗi, dừng trước khi thay container. Khi backend hoặc Flyway lỗi, giữ volume, kiểm tra `docker compose logs --tail 100 backend postgres camunda` và chờ backend khỏe trước khi tạo lại frontend. Khi frontend trả 502, kiểm tra backend rồi chạy lại dòng tạo frontend.

```powershell
docker compose build backend frontend
if ($LASTEXITCODE -ne 0) { throw 'Build thất bại.' }
docker compose up -d --no-deps backend
if ($LASTEXITCODE -ne 0) { throw 'Backend chưa khởi chạy.' }
$health = $null
for ($i = 0; $i -lt 60; $i++) {
    try { $health = Invoke-RestMethod 'http://localhost:8080/actuator/health' -TimeoutSec 3 } catch {}
    if ($health.status -eq 'UP') { break }
    Start-Sleep -Seconds 2
}
if ($health.status -ne 'UP') { throw 'Backend chưa UP. Xem log backend, PostgreSQL và Camunda.' }
$versions = @(docker compose exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT version FROM flyway_schema_history WHERE success ORDER BY version::integer')
if ($LASTEXITCODE -ne 0 -or ($versions -join ',') -ne ((1..24) -join ',')) { throw 'Flyway chưa đủ V1 đến V24.' }
docker compose up -d --no-deps --force-recreate frontend
if ($LASTEXITCODE -ne 0) { throw 'Frontend chưa khởi chạy.' }
(Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 10).StatusCode
```

### 3. Kiểm tra nhanh trên website chính

Mở `http://localhost:5173` (hoặc cổng đã cấu hình). Chọn vai trò, nhập email và mật khẩu hiện hành, rồi mở danh sách yêu cầu. Kiểm tra một hồ sơ minh họa. Trong tài khoản PĐT, mở **Quản lý thiết bị phòng** và chọn một phòng. Nếu phòng chưa có danh mục hoặc kiểm kê, trạng thái dự kiến là **Chưa xác minh thiết bị**. Tám nhóm thiết bị có sẵn từ V21. V22 bổ sung nguồn danh mục minh họa. Dùng [hướng dẫn Preview, Apply và Verify](../archive/FINAL-BO-SUNG-2.md#cập-nhật-windows) nếu cần dữ liệu trình diễn.

Nếu đăng nhập báo sai vai trò, đối chiếu vai trò với tài khoản đã chọn. Nếu thấy giao diện cũ, tải lại bằng Ctrl+F5 và kiểm tra container frontend của đúng project. Bản nâng cấp sử dụng dữ liệu đang có trên PostgreSQL.

## Khởi chạy và tạo kịch bản QA

### 1. Khởi chạy project riêng

Chạy **một dòng** sau tại repository. Kết quả mong đợi là thông báo QA tại `http://localhost:15203` và đủ Flyway V1–V24. Tiếp tục khi script báo sẵn sàng. Khi có lỗi, đọc tên project được in, kiểm tra Docker Desktop, phiên bản Compose và cổng QA. Cổng tùy chỉnh cần truyền nhất quán ở cả Start, Seed và Stop.

```powershell
.\tools\demo\p3a-qa.ps1 -Action Start
```

Nếu Windows chặn việc chạy script vì execution policy, chạy **một dòng** sau trong process PowerShell riêng. Kết quả và điều kiện tiếp tục giống lệnh trên.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tools\demo\p3a-qa.ps1 -Action Start
```

Xử lý lỗi dịch vụ bằng cách chạy **một dòng** xem log. Kết quả mong đợi là thấy log của project QA; đọc lỗi đầu tiên và sửa trước khi gọi lại Start. Project chính tại `5173` tiếp tục dùng file Compose và volume hiện tại của nó.

```powershell
docker compose -p studenthub-p3a-qa-1 -f compose.yaml -f tools/demo/compose/compose.p3a-qa.yaml logs --tail 100 backend postgres camunda
```

Image backend QA dịch đồng hồ ứng dụng về giờ làm việc phù hợp nếu cần. Lịch và các khoảng chờ tiếp tục tiến theo thời gian. Script lưu độ lệch trên container để lần Start tiếp theo dùng cùng mốc. Dockerfile backend chính giữ đồng hồ sản phẩm. Sau khi lịch thử đã qua khung tạo kịch bản, dừng project cũ rồi dùng `-Instance 2` nhất quán ở Start, Seed, Stop để mở bộ thử mới. Các volume của instance trước được giữ lại.

### 2. Tạo kịch bản

Chạy **một dòng** sau khi Start thành công. Kết quả mong đợi là bảy mã đơn, liên kết sinh viên và tác nghiệp, và ngày nghiệp vụ mô phỏng. Một lượt ở cửa sổ nhận phòng khoảng 28 phút, năm lượt đã được bàn giao qua API, một lượt chưa đến giờ. Nếu lỗi, xem log QA. Lần Seed tiếp theo tạo đợt mới với tên phòng riêng, giữ lịch sử đợt cũ.

```powershell
.\tools\demo\p3a-qa.ps1 -Action Seed
```

Việc tạo fixture dừng ở mốc P1 đã phê duyệt và ghi đầy đủ người duyệt, phiên và lịch chiếm phòng. P2 và P3 chạy worker Camunda thực tế. Script dùng API nhân viên để nhận năm phòng và chờ Camunda gắn process cho từng phiên trước khi in đường dẫn. Phê duyệt P1 qua xác nhận thật được kiểm tra riêng bằng bộ hồi quy P1.

### 3. Đăng nhập và đi qua các luồng

Mở URL QA ở tab hoặc hồ sơ trình duyệt riêng. Chọn **Đăng nhập với tài khoản**, rồi chọn vai trò. Vai trò demo dùng cùng mật khẩu được ghi trong [hướng dẫn tài khoản](../deployment/TAI-KHOAN-DEMO.md).

| Vai trò | Tài khoản demo | Vị trí làm việc |
| --- | --- | --- |
| Sinh viên | `demo@vnu.edu.vn` | Thủ tục hành chính → Danh sách yêu cầu → mở mã đơn |
| CVHT | `cvht.demo@vnu.edu.vn` | Thủ tục hành chính → Yêu cầu cần xác nhận hoặc Lịch sử xác nhận |
| Chủ nhiệm CLB | `clb.demo@vnu.edu.vn` | Thủ tục hành chính → Yêu cầu cần xác nhận hoặc Lịch sử xác nhận |
| PĐT | `pdt.demo@vnu.edu.vn` | Thủ tục hành chính → Quản lý mượn phòng → Quản lý sự cố |
| Nhân viên phòng chờ giảng | `staff.demo@example.invalid` | Thủ tục hành chính → Quản lý mượn phòng → Bàn giao phòng hoặc Sử dụng phòng và xử lý sự cố |

- **READY.** Nhân viên mở đường dẫn tác nghiệp, kiểm tra người nhận `SV-DEMO-01`, đánh dấu đủ điều kiện, ghi tình trạng phòng/thiết bị và xác nhận bàn giao. Sinh viên mở chi tiết đơn để thấy biên bản và chức năng sử dụng phòng. **FUTURE** hiển thị cửa sổ nhận và hướng dẫn, chờ đến giờ mới bàn giao.
- **USE.** Sinh viên gia hạn khoảng 10 phút so với giờ kết thúc đã in. Sau đó thử gia hạn đến giờ đã in cộng 12 phút để thấy thông báo xung đột khoảng đệm với lịch dạy bổ sung đã có. Tra cứu lịch phòng theo ngày QA để xem giờ đã gia hạn và chuyển giữa Tất cả phòng với phòng USE.
- **MINOR.** Sinh viên báo sự cố thiết bị. Nhân viên ghi kết quả kiểm tra, phân loại sự cố nhỏ, lưu kết quả khắc phục và tình trạng thiết bị. Phiên tiếp tục sử dụng.
- **AGREE và DECLINE.** Sinh viên báo sự cố, nhân viên ghi dừng sử dụng và báo PĐT. PĐT khóa phòng. Nhân viên tìm và đề xuất phòng hậu tố `ALT-A` hoặc `ALT-B` của đợt hiện tại. Sinh viên xem đề xuất ở chi tiết đơn và phản hồi cho nhân viên. Nhân viên ghi quyết định theo quyền hiện hành. Với AGREE, kiểm tra và xác nhận bàn giao phòng thay thế để tiếp tục sử dụng. Tra lịch kiểm tra phòng mới và nguồn phòng ban đầu. Với DECLINE, phiên chuyển chờ kiểm tra trả phòng theo ngoại lệ an toàn.
- **RETURN.** Sinh viên gửi ảnh PNG hoặc JPEG hợp lệ rồi kiểm tra trạng thái **Chờ kiểm tra trả phòng** và thông báo nhân viên. Nhân viên dùng tab Trả phòng để ghi kiểm tra và xác nhận tiếp nhận lại.

### 4. Dừng QA

Chạy **một dòng** ở repository khi đã xong. Kết quả mong đợi là các container QA dừng và hai volume được giữ. Khi có lỗi, kiểm tra đúng `-Instance` và Docker Desktop rồi chạy lại Stop.

```powershell
.\tools\demo\p3a-qa.ps1 -Action Stop
```
