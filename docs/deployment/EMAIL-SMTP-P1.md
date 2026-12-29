# 2E · Email SMTP cho quy trình P1

`OUTBOX` là chế độ mặc định. Người được giao xác nhận có thể mở liên kết ngay trong chi tiết đơn từ hộp thư demo. `SMTP` cũng ghi vào outbox, rồi worker gửi sau khi giao dịch đã commit. Các bản ghi sinh trước khi bật SMTP vẫn ở chế độ cũ. Bộ đếm xác nhận, SLA PĐT, các sự kiện P1 và luồng xét duyệt dùng cùng quy tắc hiện có.

## Cập nhật trên Windows

Dùng PowerShell trong checkout Windows và đúng Compose project đang chứa dữ liệu. Xem lịch sử hai đơn trước khi cập nhật.

```powershell
Get-Content -Raw -Encoding UTF8 tools/demo/sql/check_confirmation_history.sql | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub
```

Truy vấn chỉ đọc hiển thị mã đơn, quyết định cấp 1 và thời gian, lệnh workflow, số lần phát hành nhắc và trạng thái SMTP. Đối chiếu từng mã đơn với thời điểm ra quyết định và thời điểm SMTP chấp nhận thư. Một thư đã được Gmail nhận có thể xuất hiện trong hộp thư sau thời điểm đó.

Sau khi phiên bản 02A được duyệt và có commit trên nhánh phát hành, sao lưu và kiểm tra bản sao trước khi chuyển mã. Giữ nguyên tên Compose project, volume và cấu hình `.env` hiện tại.

```powershell
git status --short --branch
docker compose ps
$dump = "studenthub-before-02a-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
New-Item -ItemType Directory -Force .data | Out-Null
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw "Sao lưu thất bại" }
docker compose exec -T postgres pg_restore --list "/tmp/$dump" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không đọc được bản sao lưu" }
docker compose cp "postgres:/tmp/$dump" ".data/$dump"
if ($LASTEXITCODE -ne 0) { throw "Chưa sao chép được bản sao lưu" }
```

Với working tree sạch, chạy `git fetch origin`, sau đó `git switch --detach <SHA-02A-đã-duyệt>` với SHA được bàn giao. Kiểm tra `git rev-parse HEAD` trước khi build.

```powershell
docker compose build backend frontend
if ($LASTEXITCODE -ne 0) { throw "Build thất bại" }
docker compose up -d --no-deps backend frontend
if ($LASTEXITCODE -ne 0) { throw "Không khởi động được dịch vụ" }
docker compose restart frontend
docker compose ps
```

Đợi `http://localhost:8080/actuator/health` trả `UP`, mở `http://localhost:5173` và đối chiếu lại hai đơn bằng truy vấn trên. Trên máy dùng cổng riêng, sử dụng cổng đang cấu hình.

## Cấp địa chỉ nhận email cho tài khoản demo

Sao chép script rồi chạy trong terminal tương tác. Lặp lại lệnh thứ hai cho từng định danh cần nhận email. Chỉ dùng địa chỉ bạn quản lý hoặc đã được chủ hộp thư đồng ý dùng để thử. Một hộp thư có thể nhận cho nhiều tài khoản. Để trống email nhận để gỡ địa chỉ của tài khoản.

```powershell
docker compose cp tools/demo/sql/configure_notification_email.sql postgres:/tmp/studenthub-demo-email.sql
docker compose exec postgres psql -X -U studenthub -d studenthub -f /tmp/studenthub-demo-email.sql
```

| Tài khoản | Định danh nhập vào script |
| --- | --- |
| Sinh viên | `demo@vnu.edu.vn` |
| CVHT | `cvht.demo@vnu.edu.vn` |
| Chủ nhiệm CLB | `clb.demo@vnu.edu.vn` |
| PĐT | `pdt.demo@vnu.edu.vn` |
| Nhân viên | `staff.demo@example.invalid` |

PĐT và nhân viên nhận thông báo trên website. Chỉ ba vai trò sinh viên, CVHT và chủ nhiệm CLB nhận email P1/P2. Địa chỉ thực tế phải có cả trong `notification_email` và `SMTP_ALLOWED_RECIPIENTS`. Định danh đăng nhập tiếp tục dùng để kiểm tra quyền xác nhận.

## Bật Gmail SMTP

Bật xác minh hai bước cho tài khoản Gmail gửi, rồi tạo App Password tại trang Google Account. Một số tài khoản cơ quan hoặc có chính sách bảo mật có thể không thấy tùy chọn này. [Cách tạo App Password](https://support.google.com/accounts/answer/185833) · [Trang quản lý App Password](https://myaccount.google.com/apppasswords)

Cập nhật file `.env` ngay tại thư mục repo. Nếu chưa có file, chạy `Copy-Item .env.example .env`. Nếu đã có, giữ các thiết lập PostgreSQL và Camunda đang dùng, rồi bổ sung các biến bên dưới. Thay giá trị mẫu bằng dữ liệu lưu riêng trên máy. Nhập App Password liền nhau và tránh đăng nó vào log, ảnh hoặc GitHub. Git bỏ qua `.env` và các biến thể cục bộ.

```dotenv
EMAIL_MODE=SMTP
BASE_URL=http://localhost:5173
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_AUTH=true
SMTP_STARTTLS=true
SMTP_USERNAME=your-sender@gmail.com
SMTP_PASSWORD=
SMTP_FROM=
SMTP_ALLOWED_RECIPIENTS=your-test-inbox@example.invalid
```

`SMTP_FROM` để trống sẽ dùng địa chỉ `SMTP_USERNAME`. Danh sách cho phép phân tách bằng dấu phẩy. `BASE_URL` phải mở được trên máy người nhận. Với localhost, mở email trên chính máy Windows chạy demo. Worker dùng timeout kết nối 5 giây, đọc và ghi 10 giây. Gmail yêu cầu xác thực và STARTTLS trên cổng 587.

```powershell
docker compose up -d --force-recreate backend
Invoke-RestMethod http://localhost:8080/actuator/health
```

## Kiểm tra email thật

1. Đăng nhập Sinh viên Demo tại `http://localhost:5173`, gửi **đơn mới** hợp lệ cho Lớp hoặc CLB. Chọn thời gian trước ít nhất 48 giờ và phòng khả dụng.
2. Mở hộp thư đã cấu hình cho người xác nhận. Tìm tiêu đề **[StudentHub Demo][CVHT] Yêu cầu xác nhận · P1-…** hoặc tiêu đề tương ứng với chủ nhiệm CLB và kiểm tra mục Spam nếu cần. Mở nút trong email, đăng nhập bằng **định danh demo** CVHT hoặc chủ nhiệm CLB tương ứng, rồi xác nhận trên trang chi tiết.
3. PĐT Demo xét duyệt trong giờ làm việc. Kiểm tra email kết quả trong hộp thư đã cấu hình cho sinh viên. Nếu dùng chung hộp thư, kiểm tra mã đơn và sự kiện trong tiêu đề/nội dung.

Xem số lượng trạng thái SMTP bằng truy vấn sau. `SENT` ghi nhận máy chủ SMTP đã chấp nhận thư. Hộp thư thực tế là nơi kiểm tra thư đã tới.

```powershell
docker compose exec -T postgres psql -X -U studenthub -d studenthub -c "SELECT status,last_error,count(*) FROM email_outbox WHERE smtp_requested GROUP BY status,last_error ORDER BY status"
```

| Trạng thái | Diễn giải |
| --- | --- |
| `PENDING` / `SENDING` | Đang chờ / đã được worker nhận xử lý |
| `SENT` | Máy chủ trả thành công sau DATA |
| `FAILED` | Từ chối dứt khoát hoặc lỗi tạm thời đã hết số lần thử |
| `BLOCKED` | Chưa cấu hình SMTP, ngoài phạm vi demo hoặc danh sách cho phép, địa chỉ đã đổi, hay liên kết hết hiệu lực |
| `UNCERTAIN` | Mất phản hồi sau khi bắt đầu gửi hoặc worker bị gián đoạn khi đang xử lý |

Lỗi tạm thời được thử lại tối đa ba lần gửi, với hai khoảng chờ 10 và 30 giây. Worker đánh dấu `UNCERTAIN` sau hai phút nếu tiến trình giữ claim bị gián đoạn. SMTP không cung cấp khóa idempotency cho một giao dịch đã mất phản hồi. Worker dừng gửi lại các trường hợp chưa rõ kết quả để tránh gửi trùng. Người được giao vẫn có thể mở liên kết còn hiệu lực qua hộp thư demo.

Để quay về chế độ demo, sửa `EMAIL_MODE=OUTBOX` trong `.env` rồi chạy lại `docker compose up -d --force-recreate backend`. Chế độ này ngừng worker SMTP. Các email từng được xếp hàng rõ ràng trong chế độ SMTP có thể tiếp tục khi bật lại nếu vẫn đủ điều kiện. Email mới tạo trong OUTBOX tiếp tục ở hộp thư demo. Việc bật SMTP chỉ xử lý các bản ghi được xếp hàng ở chế độ SMTP. Liên kết mới đặt token trong fragment URL để trình duyệt giữ nó khi mở trang. Các liên kết cũ vẫn mở được và access log frontend bỏ query string.

## Kiểm thử cục bộ

Cloud dùng máy chủ SMTP giả lập `tests/integration/smtp_sink.py`, giới hạn ở `example.invalid`, trên project PostgreSQL/Camunda tổng hợp riêng. `tests/integration/smtp_outbox.py` kiểm tra MIME, trạng thái, nội dung P1, phạm vi cho phép, retry, kết quả không xác định và token bị thu hồi. Các ca phê duyệt chạy trong giờ làm việc của đồng hồ test. Quy trình gửi từ Gmail thật cần được nghiệm thu trên Windows bằng hộp thư của bạn.

`tests/integration/confirmation_delivery.py` kiểm tra xác nhận cạnh tranh với timer, khôi phục sau khi dừng dịch vụ, lịch sử thư đã gửi và phân luồng khi nhiều vai trò dùng chung một hộp thư. Chạy với Compose project riêng `studenthub-02a-acceptance`, đồng hồ thực, `CONFIRMATION_DURATION=PT18S` và SMTP sink nội bộ tên `sink`. Sau Flyway, dùng `tests/fixtures/p1_fixture.sql` và `tools/demo/sql/setup_directory.sql` trên database QA trống. Gán năm định danh demo vào `shared@example.invalid` trong QA và cho phép thêm `permanent-advisor@example.invalid` và `temporary-advisor@example.invalid` để kiểm tra lỗi và retry.

```powershell
python tests/integration/confirmation_delivery.py --compose-file <compose-qa> --capture <thu-muc-capture>
```

Script chủ động dừng và khởi động backend cùng Camunda của project QA. Dùng đường dẫn thư mục nhận thư được mount vào `/capture` của SMTP sink.
