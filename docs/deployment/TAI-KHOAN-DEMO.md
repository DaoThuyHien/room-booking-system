# 2D · Tài khoản demo trên website chính

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](../business-process/README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Bộ tài khoản phục vụ trình diễn P1 tại `http://localhost:5173`. Đơn mượn dùng danh mục phòng, thời khóa biểu và điều kiện xét duyệt của website chính. Dữ liệu học vụ demo được đánh dấu bằng `is_demo` và đếm riêng.

| Tài khoản | Định danh đăng nhập | Quyền |
| --- | --- | --- |
| Sinh viên Demo | `demo@vnu.edu.vn` | Gửi và theo dõi đơn của mình. Được đại diện lớp, CLB và nhóm demo |
| CVHT Demo | `cvht.demo@vnu.edu.vn` | Xác nhận đơn lớp và nhóm được giao |
| Cán bộ PĐT Demo | `pdt.demo@vnu.edu.vn` | Xét duyệt P1 trong giờ làm việc |
| Nhân viên phòng chờ giảng Demo | `staff.demo@example.invalid` | Xem danh sách và lịch phòng theo ngày |
| Chủ nhiệm CLB Demo | `clb.demo@vnu.edu.vn` | Xác nhận đơn CLB được giao |

Màn hình **Đăng nhập với tài khoản** sử dụng mật khẩu demo `Demo@123456` đã có trong dự án. Giữ `APP_DEMO=true` cho bản chạy cục bộ. Flyway V13 bổ sung vai trò `LECTURE_STAFF`, dấu nhận diện cho các bảng danh mục và cột `users.notification_email`. Bản ghi phân công GVCN được phân biệt thông qua lớp. Chương trình thiết lập dùng lại tài khoản đã có, dừng và rollback nếu mã dành riêng hoặc quan hệ đã cấu hình xung đột.

Nhập email và mật khẩu. Hệ thống xác định vai trò từ tài khoản. Nhấn vào ô email hoặc mũi tên để xem các tài khoản từng đăng nhập thành công trong trình duyệt. Mật khẩu do Chrome hoặc Edge lưu và tự điền theo cài đặt của người dùng. Phiên sinh viên và người xác nhận cấp 1 có hiệu lực 30 phút. Phiên PĐT và nhân viên được gia hạn khi hoạt động, có thể thu hồi và hết hạn sau thời gian không hoạt động. VNU mail và UET mail là các lựa chọn mô phỏng.

## Cài vào database chính trên Windows

Mở PowerShell tại repo đang dùng với project Compose chính. Khởi động PostgreSQL và sao lưu trước khi cập nhật backend lên V13.

```powershell
git switch main
if ($LASTEXITCODE -ne 0) { throw "Không chuyển được nhánh" }
docker compose up -d --wait postgres
if ($LASTEXITCODE -ne 0) { throw "PostgreSQL chưa sẵn sàng" }

$dump = "studenthub-before-v13-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
New-Item -ItemType Directory -Force .data | Out-Null
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw "Sao lưu thất bại" }
docker compose exec -T postgres pg_restore --list "/tmp/$dump" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không đọc được bản sao lưu" }
docker compose cp "postgres:/tmp/$dump" ".data/$dump"
if ($LASTEXITCODE -ne 0) { throw "Chưa sao chép được bản sao lưu về Windows" }

git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Pull thất bại" }
git log -1 --oneline
docker compose up -d --build backend frontend
if ($LASTEXITCODE -ne 0) { throw "Build hoặc khởi động thất bại" }
docker compose logs --tail 80 backend
Invoke-RestMethod http://localhost:8080/actuator/health
docker compose exec -T postgres psql -U studenthub -d studenthub -c "SELECT version,success FROM flyway_schema_history WHERE version='13'"
```

Khi health báo `UP`, migration `13` có `success=t` và backend đã khởi động xong, chạy thiết lập. Dùng `docker compose` của project chính trong cả hai lệnh.

```powershell
docker compose cp tools/demo/sql/setup_directory.sql postgres:/tmp/studenthub-setup-demo.sql
if ($LASTEXITCODE -ne 0) { throw "Không chép được script thiết lập demo" }
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub -f /tmp/studenthub-setup-demo.sql
if ($LASTEXITCODE -ne 0) { throw "Thiết lập chưa áp dụng. Kiểm tra lỗi định danh hoặc liên kết hiện có" }
```

Kết quả dự kiến nếu database đã nghiệm thu 2A:

| Danh mục | Bản ghi dữ liệu nguồn | Bản ghi demo |
| --- | ---: | ---: |
| Sinh viên trong phạm vi | 12.764 | 1 |
| Lớp | 220 | 1 |
| Giảng viên | 251 | 1 |
| Phân công GVCN năm 2026–2027 | 220 | 1 |
| CLB | 23 | 1 |

Script có thể chạy lại và in số lượng sau mỗi lần. Các công cụ import 2A bỏ qua hồ sơ demo khi đồng bộ dữ liệu nguồn. Để đối chiếu 105 phòng/địa điểm, 83 phòng được cấp quyền và 21.376 khoảng thời khóa biểu, dùng [SQL nghiệm thu danh mục](../database/NHAP-DANH-MUC-HOC-VU.md#kiểm-tra-dữ-liệu-sau-apply).

## Trình diễn trong trình duyệt

1. Đăng nhập **Sinh viên Demo** ở `http://localhost:5173`. Vào **Thủ tục hành chính → Tạo yêu cầu → Mượn phòng học/hội trường**.
2. Chọn **Lớp** để thấy `K71-DEMO`, **Cố vấn Demo**, `cvht.demo@vnu.edu.vn`. Với **Câu lạc bộ**, tìm **CLB Demo**, chọn kết quả, nhập **Chủ nhiệm CLB Demo** và `clb.demo@vnu.edu.vn`. Với **Khác**, điền **Nhóm học tập Demo**, **Cố vấn Demo**, **Phụ trách nhóm** và `cvht.demo@vnu.edu.vn`.
3. Chọn thời gian hợp lệ trước ít nhất 48 giờ, tra cứu phòng, chọn phòng và gửi. Ghi lại URL chi tiết đơn.
4. Đăng nhập đúng người xác nhận ở một phiên trình duyệt riêng. Mở chi tiết đơn và nhấn **Mở liên kết từ hộp thư demo**, chọn **Xác nhận yêu cầu**. Nếu outbox chưa có liên kết, chờ tiến trình khởi tạo và thử lại. Backend vẫn kiểm tra người nhận, hiệu lực và số lần dùng token.
5. Đăng nhập **PĐT Demo** và phê duyệt hoặc từ chối trong giờ làm việc. Sau khi P1 chốt, đăng nhập **Nhân viên phòng chờ giảng Demo**, chọn phòng và ngày để tra cứu lịch đã chốt.

[Ảnh lựa chọn tài khoản](../images/demo-directory/login.png) · [Tự điền lớp](../images/demo-directory/class.png) · [Chọn CLB](../images/demo-directory/club.png) · [Mở liên kết xác nhận](../images/demo-directory/outbox.png) · [Màn hình nhân viên](../images/demo-directory/staff.png)

Các email trong bảng là định danh đăng nhập cục bộ. Hệ thống lưu địa chỉ nhận cho bản ghi outbox mới bằng `notification_email` nếu quản trị viên có cấu hình, rồi mới dùng định danh đăng nhập làm giá trị mặc định. Cấu hình địa chỉ nhận không thay đổi đăng nhập, người có quyền xác nhận hoặc token. Mail vẫn ở outbox. Tích hợp dịch vụ gửi mail và nghiệp vụ P2–P4 dành cho các tác vụ sau.

## Website kiểm thử riêng

Project `studenthub-2b-demo` tiếp tục dùng dữ liệu tổng hợp và cổng `25174`. Nếu cần cập nhật image để thấy vai trò nhân viên mới, dùng các lệnh build project đó trong [hướng dẫn 2C](../business-process/DE-XUAT-PHONG.md#cập-nhật-website-kiểm-thử-2b). Bộ dữ liệu giả lập 2B đã có liên kết và quyền P1 riêng.
