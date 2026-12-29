# P2 · Nhận và bàn giao phòng, thiết bị

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

## Ánh xạ quy trình

Nguồn nghiệp vụ là Bước 8–10, BR20, BR21, BR25–29, BR36–40, BR42, ALT10, EX04, EX05, mục 9.2 và 10.4 của tài liệu TO-BE. Trong BPMN tổng thể, P2 là subprocess `Activity_0jgpegg`. Bản chạy Zeebe triển khai nó thành process riêng `studenthub-room-handover`. Backend thêm lượt bàn giao trong cùng giao dịch ghi lịch P1. Dispatcher phát `P2_START` với khóa phiên đã lưu và Camunda đăng ký process key duy nhất. BPMN P1 đã triển khai tiếp tục chạy với mô hình hiện tại.

| Nút hoặc nhóm nút TO-BE | Bản triển khai |
| --- | --- |
| Bắt đầu P2, chờ `handoverOpenAt` | `p2_seed` tạo một lượt cho phiên phù hợp. `p2.bind` liên kết instance. Timer BPMN chờ giờ mở |
| `p2.notify-handover-schedule` | Worker ghi thông báo trên website cho nhân viên trực và sinh viên. Sinh viên nhận thêm email theo cấu hình outbox. |
| Kiểm tra điều kiện và xác nhận, `p2RoomReady` | **Quản lý bàn giao phòng** → kiểm tra ca trước và xác nhận. Backend kiểm tra quyền, người nhận, cửa sổ, lịch, phòng và thiết bị. API ghi biên bản trước khi phát tín hiệu. `p2.record-handover` đọc kết quả đã commit |
| Ghi sự cố, `p2RepairPossible`, khắc phục, báo PĐT | Các thao tác `INCIDENT`, `REASSESS`, `REPAIR`, `ESCALATE` của API. Khắc phục xong quay lại kiểm tra |
| `p2.find-replacement-room`, `p2ReplacementAvailable` | Nhân viên mở danh sách thay thế. API kiểm tra toàn bộ phần lịch còn lại, xếp nhóm nhỏ nhất đủ chỗ trước theo tầng/tòa/mã phòng. Nhân viên ghi đề xuất |
| `p2ReplacementAccepted`, `p2.commit-replacement-room` | Nhân viên ghi ý kiến thực tế của người mượn. API khóa và kiểm tra lại lịch rồi cập nhật trong một giao dịch. Nếu phát sinh trùng lịch, giữ phòng cũ và quay lại tìm phòng |
| `p2.record-handover-failure` và `p2.notify-handover-failure` | API ghi nhận từ chối đổi phòng hoặc xác minh không còn phòng phù hợp, giải phóng lịch của lượt và thêm thông báo trong một giao dịch |
| `p2.cancel-overdue-handover` và `p2.notify-overdue-handover` | Worker timer đối chiếu trạng thái rồi hủy và thêm thông báo trong cùng giao dịch |
| `handoverSuccessful` và sang Bước 10 | BPMN đọc kết quả đã commit. Thành công dẫn tới timer bắt đầu sử dụng và `p2.begin-use`; thất bại kết thúc nhánh P2 |

Các gateway về kiểm tra, sửa và đổi phòng dùng trạng thái và dữ liệu đã xác minh ở Spring Boot. Các User Task TO-BE tương ứng với thao tác trên website. BPMN duy trì một cửa sổ chờ kết quả dùng chung trong thời gian nhân viên xử lý; nó không tạo một User Task Camunda độc lập cho mỗi nút của tài liệu. Cách này giữ cập nhật lịch, nhật ký và outbox trong cùng giao dịch và giúp timer vẫn chạy trong mọi nhánh.

## Trạng thái, lịch và điểm nối P3

- `PENDING` là chờ bàn giao. UI tính **Chưa đến giờ** hoặc **Đến giờ** dựa vào clock backend. Giờ mở bằng thời điểm bắt đầu trừ 30 phút. Mốc bắt đầu cộng 30 phút còn hợp lệ. Timer hủy chạy sau mốc đó và giữ quyền ưu tiên của giao dịch bàn giao đã commit.
- `INCIDENT` là đang xử lý sự cố. Sau khi khắc phục hoặc chuyển phòng, lượt quay lại `PENDING` và cần kiểm tra lại. Phòng có sự cố chưa được làm rõ vẫn bị chặn ở bước bàn giao. PĐT có thể ghi nhận phòng an toàn sau kiểm tra.
- `HANDED_OVER` là đã nhận sớm. Lịch phòng tính chiếm dụng từ lúc bàn giao thực tế. Đến giờ bắt đầu, Camunda chuyển `IN_USE`. Nhận đúng giờ hoặc muộn trong giới hạn và còn thời gian sử dụng chuyển thẳng `IN_USE`.
- `FAILED` là không thể bàn giao. `OVERDUE` là hết giờ nhận. `WITHDRAWN` là lịch đã được hủy hoặc bị thay thế hợp lệ từ P1. Mỗi trạng thái kết thúc có `handoverSuccessful=false`.
- P1 tiếp tục lưu `APPROVED` là kết quả phê duyệt. P2 lưu kết quả theo lượt. Hủy quá hạn giải phóng **chỉ** phạm vi lịch của lượt, không biến kết quả P1 thành thất bại xét duyệt. P1 từ chối hủy hoặc thay lịch sau khi đã có biên bản bàn giao, theo BR25.
- Lịch cố định nhiều ngày có một lượt cho mỗi phiên. Lịch liên tục có một lượt ở ngày đầu. Các ngày kế tiếp cần ghi nhận đóng và kiểm tra ngày trước rồi mở phòng trong giờ đã duyệt. Lịch không chiếm dụng qua đêm. Dữ liệu đóng/mở lưu theo phiên.
- Nhân viên ghi nhận đã đối chiếu trả phòng của ca trước nếu có. Đây là xác nhận điều kiện đầu vào cho ca sau. P4 sẽ sử dụng dữ liệu này cùng hồ sơ trả phòng khi triển khai.
- P3 có thể lấy các lượt `IN_USE` với `handoverSuccessful=true`, đọc biên bản và các slot còn hiệu lực. P2 hiện kết thúc ở điểm nối **Đủ điều kiện chuyển sang P3**. Trạng thái hoàn tất yêu cầu cha, quy trình trả phòng, gia hạn và sự cố trong lúc sử dụng thuộc P3/P4.

## PostgreSQL và API

V15 giữ khóa ngoại từ lịch sang phiên đã duyệt. `room_calendar.occupancy_start_at` bổ sung thời điểm chiếm dụng thực tế và exclusion constraint kiểm tra cả biên mới. Với lượt thay phòng muộn, lịch phòng mới áp dụng từ lúc chuyển cho thời gian còn lại, còn mã và mốc lịch đã duyệt vẫn được lưu. Buổi học và lịch của người khác giữ nguyên khi đổi hoặc hủy lượt.

- `booking_handovers` liên kết phiên đầu hoặc phiên độc lập với phòng gốc, cửa sổ, trạng thái và mã process.
- `handover_slots` nối lượt với các phiên lịch. `handover_records` chứa biên bản gốc, nhân viên, người nhận, thời điểm, phòng thực tế và JSON danh sách thiết bị.
- `handover_events`, `handover_incidents`, `handover_authorizations`, `handover_prior_checks` và `handover_daily_access` lưu quyết định, ghi nhận đối chiếu và theo dõi giữa các ngày.
- Các đơn cũ đã chốt còn cửa sổ (lịch liên tục tính theo ngày đầu) được đối soát. Lịch lịch sử đã qua cửa sổ trước lúc đối soát không bị hủy hồi tố.

| API | Quyền |
| --- | --- |
| `GET /api/handovers?date=&roomId=&requestId=` và `GET /api/handovers/{sessionId}` | Sinh viên xem đơn mình, nhân viên và PĐT được tra cứu |
| `GET /api/handovers/{sessionId}/replacement-rooms` | Nhân viên, trong nhánh cần đổi phòng và còn cửa sổ |
| `POST /api/handovers/{sessionId}/actions` | Sinh viên ủy quyền trên đơn mình, nhân viên bàn giao và xử lý sự cố, PĐT xác nhận an toàn. `operationId` dùng để trả kết quả an toàn khi gửi lại |

## Cập nhật trên Windows

Mở PowerShell ở thư mục project đang dùng PostgreSQL đã nghiệm thu. Sao lưu trước khi chạy backend mới.

```powershell
git switch main
if ($LASTEXITCODE -ne 0) { throw "Không chuyển được nhánh" }
docker compose up -d --wait postgres
if ($LASTEXITCODE -ne 0) { throw "PostgreSQL chưa sẵn sàng" }

$dump = "studenthub-before-v15-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
New-Item -ItemType Directory -Force .data | Out-Null
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw "Sao lưu thất bại" }
docker compose exec -T postgres pg_restore --list "/tmp/$dump" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không đọc được bản sao lưu" }
docker compose cp "postgres:/tmp/$dump" ".data/$dump"
if ($LASTEXITCODE -ne 0) { throw "Chưa sao chép được bản sao lưu" }

git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Pull thất bại" }
git log -1 --oneline
docker compose up -d --build backend frontend
if ($LASTEXITCODE -ne 0) { throw "Build hoặc khởi động thất bại" }
$health = $null
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  try { $health = Invoke-RestMethod http://localhost:8080/actuator/health } catch {}
  if ($health.status -eq "UP") { break }
  Start-Sleep -Seconds 2
}
if ($health.status -ne "UP") { throw "Backend chưa báo UP" }
docker compose exec -T postgres psql -U studenthub -d studenthub -c "SELECT version,success FROM flyway_schema_history WHERE version='15'"
```

Sau khi backend báo `UP` và phiên bản 15 có `success=t`, [đối chiếu danh mục phòng và học vụ](../database/NHAP-DANH-MUC-HOC-VU.md#kiểm-tra-dữ-liệu-sau-apply). Bản chính tiếp tục dùng tài khoản, PostgreSQL và cấu hình email đã có.

1. Sinh viên Demo gửi đơn P1 và mở **Xem lượt bàn giao** sau khi đúng người xác nhận và PĐT duyệt.
2. Khi đến cửa sổ nhận phòng, đăng nhập **Nhân viên phòng chờ giảng Demo** và chọn **Quản lý bàn giao phòng**. Lọc ngày, phòng và trạng thái. Mở mã đơn/phiên cần nhận.
3. Đối chiếu mã người nhận, ca trước, phòng trống, an toàn và thiết bị. Nhập tình trạng thực tế rồi xác nhận. Với tình huống thử có sự cố, ghi rõ lý do, sửa hoặc tìm phòng khác. Ghi nhận quyết định thực tế trước khi đổi.
4. Sinh viên xem biên bản và phòng thực tế. PĐT xem sự cố và các lượt hết hạn trong mục **Bàn giao phòng**.

[Ảnh quản lý bàn giao](../images/p2/management.png) · [Ảnh xác nhận bàn giao và kiểm tra thiết bị](../images/p2/confirmation.png). Cả hai ảnh dùng dữ liệu tổng hợp trên QA.

## Đồng hồ kiểm thử

Bản chính dùng thời gian thực. Thử nhanh trong project Docker riêng có thể dùng bản build kiểm thử với `java.time.Clock.offset` và dữ liệu giả lập. Hẹn giờ của P2 chuyển thời lượng còn lại từ clock thử sang thời gian broker lúc khởi tạo. Bài test đi qua P1 thực sự để kiểm chứng liên kết, sau đó dùng dữ liệu P1 giả lập đã chốt với cửa sổ gần thời điểm chạy để kiểm thử các ngả P2 và timer Camunda. Đây là hai phần kiểm thử. Chế độ điều khiển tiến thời gian cho cả một kịch bản P1–P4 trên website chưa có.

Để lặp lại kiểm thử, dùng bản sao mã nguồn riêng và một Compose project với PostgreSQL, broker và cổng tách riêng. Đặt tên project là `studenthub-2d-qa`. Dùng `EMAIL_MODE=OUTBOX` và chạy `python tests/integration/demo_directory.py --compose-file <compose-qa> --base-url <api-qa>` một lần trên cơ sở dữ liệu QA trống để tạo danh mục thử. Nếu cần thử ngoài giờ PĐT, trên bản sao mã nguồn QA có thể thay bean Clock trong `BookingApplication` bằng `Clock.offset(Clock.systemUTC(), java.time.Duration.ofSeconds(Long.parseLong(System.getenv("TEST_CLOCK_OFFSET_SECONDS"))))`. Đặt biến này lúc build/chạy QA sao cho giờ VN của API rơi vào một ngày làm việc, ví dụ thứ Hai 10:00. Giữ nguyên offset trong một lần chạy để các timer đã lập và các mốc backend tiếp tục cùng tiến. Tùy chọn này chỉ áp dụng cho bản build QA và không cập nhật thời gian broker.

```powershell
python tests/integration/p2_workflow.py --compose-file <compose-qa> --base-url <api-qa>
python tests/integration/api_p1.py --base-url <api-qa>
cd frontend
npm test
npm run build
```

Dòng JSON cuối của bài thử P2 cung cấp mã phiên cho `tests/browser/p2_browser.cjs`. Chạy script với Node.js có Playwright, truyền JSON đó làm đối số và đặt `BASE_URL` theo frontend QA. Script lưu ảnh của danh sách và thao tác xác nhận vào `test-results/p2` theo mặc định.

- Dùng `--daily-access` để kiểm tra đóng và mở lại phòng với một lượt liên tục thử nghiệm đã bàn giao.
- Dùng `--smtp-capture <thư-mục-capture>` để kiểm tra mail bàn giao. Chạy `tests/integration/smtp_sink.py` dưới tên dịch vụ `smtp-test` trên mạng Docker QA, gắn thư mục nhận vào `/capture`. Dùng `EMAIL_MODE=SMTP`, `SMTP_HOST=smtp-test`, `SMTP_PORT=1025`, `SMTP_FROM=sender@example.invalid`, `SMTP_AUTH=false` và `SMTP_STARTTLS=false`. Dùng địa chỉ sinh viên thuộc allowlist trên QA. Nhân viên nhận thông báo bàn giao trên website.
- Kiểm thử timer P1 bằng `tests/integration/api_p1.py --timers` với `CONFIRMATION_DURATION=PT10S` trên bản QA dùng clock thực. P1 lên lịch timer bằng mốc tuyệt đối, vì vậy lượt thử này cần đồng hồ backend và broker cùng mốc.
