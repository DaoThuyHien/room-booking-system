# P1 chạy trên Camunda 8

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](../business-process/README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Mô hình thực thi nằm tại [`studenthub-p1.bpmn`](../../backend/src/main/resources/bpmn/studenthub-p1.bpmn). Backend dùng official `io.camunda:camunda-client-java:8.8.46` qua gRPC. Compose chạy `camunda/zeebe:8.8.46`, một broker có gateway nhúng và dữ liệu trên volume. Đây là cấu hình phát triển nội bộ, không có Tasklist/Operate/Elasticsearch và không phải cấu hình production. Có thể mở BPMN bằng Camunda Modeler để xem sơ đồ.

Compose đặt `camunda.data.secondary-storage.type=none` và `autoconfigure-camunda-exporter=false`. Hai thuộc tính được bản 8.8.46 hỗ trợ; nếu để mặc định, image tự tạo `camundaexporter` và liên tục thử kết nối Elasticsearch không tồn tại. Cấu hình này giữ broker thực thi workflow, timer và lưu snapshot/log trên volume, đồng thời tắt exporter/search không dùng trong demo.

Nếu dùng lại volume demo đã từng chạy với cấu hình exporter mặc định, broker có thể còn giữ `camundaexporter` ở trạng thái `CONFIG_NOT_FOUND`. Tắt trong cấu hình chỉ tạm dừng exporter cũ; cần xóa riêng đăng ký exporter lỗi này để nó không giữ tiến độ cắt log. Với môi trường demo **không có Elasticsearch** của repository này, kiểm tra rồi thực hiện migration một lần:

```powershell
curl.exe http://localhost:9600/actuator/exporters
curl.exe -X DELETE "http://localhost:9600/actuator/exporters/camundaexporter?dryRun=true"
# Dry run chỉ dự kiến PARTITION_DELETE_EXPORTER cho camundaexporter.
curl.exe -X DELETE http://localhost:9600/actuator/exporters/camundaexporter
curl.exe http://localhost:9600/actuator/exporters
```

Kết quả cuối phải là `[]`. Thao tác này xóa đăng ký exporter bỏ trống, không xóa process instance, đơn đăng ký hay volume PostgreSQL/Camunda. Cài mới bằng Compose hiện tại không cần bước này.

## Luồng thực thi

1. Spring Boot xác thực, kiểm tra mọi điều kiện P1 và ghi đơn `SUBMITTING` vào PostgreSQL. Không đặt lịch và không giả lập engine nếu Camunda mất kết nối.
2. [`P1Workflow`](../../backend/src/main/java/vn/edu/uet/booking/workflow/P1Workflow.java) ghi bảng dispatch `workflow_starts`, phát message `P1_START` có correlation key là ID đơn. Message start event tạo process instance. Service task `p1-initialize` lưu `process_instance_key` vào đơn và gọi `BookingService.workflowInitialConfirmation` để phát hành liên kết cấp 1.
3. Event-based gateway chờ message `P1_CONFIRM` hoặc timer tuyệt đối `confirmationDeadline`. Mở liên kết không hoàn tất tác vụ. Người xác nhận phải đăng nhập đúng tài khoản và POST quyết định với token một lần. Backend kiểm tra thẩm quyền, hash/hiệu lực token, ghi quyết định + `workflow_commands` trong cùng transaction. Dispatcher chuyển quyết định đã lưu thành message Camunda.
4. Gateway xét kết quả cấp 1. Nếu đồng ý, service task chuyển đơn sang hàng đợi PĐT; nếu từ chối, service task ghi kết thúc và thông báo.
5. PĐT đưa ra quyết định qua API có phân quyền. Message `P1_REVIEW` điều khiển gateway. Khi phê duyệt, `p1-finalize` kiểm tra lại lịch, khóa dữ liệu, áp dụng FIFO và ghi lịch chính thức một cách an toàn. Khi xung đột, không ghi lịch, kết thúc P1 với `CONFLICT`. Từ chối cần lý do và giữ lịch sử.
6. Message `P1_CANCEL` kích hoạt event subprocess ngắt toàn bộ instance đang chờ. Quyền hủy và giải phóng lịch đã được backend kiểm tra/giao dịch trước khi phát lệnh; các worker thấy đơn `CANCELLED` sẽ hủy instance trực tiếp để phục hồi cả khi message hủy cũ đã hết TTL.

Các quyết định của con người được biểu diễn bằng **message catch event + REST có xác thực**, không phải Camunda User Task/Tasklist. Các service task chỉ áp dụng quyết định đã lưu; chúng không tự quyết định thay người xác nhận hoặc PĐT. Camunda thực sự giữ trạng thái chờ, chạy timer và phân nhánh. React chỉ hiển thị dữ liệu API.

## Thời hạn và thử nghiệm

- Mặc định `CONFIRMATION_DURATION=PT8H`: token ban đầu có hiệu lực 8 giờ; mốc +8 giờ vô hiệu token cũ, nhắc lần 1; mốc +16 giờ nhắc lần 2; mốc +24 giờ quá hạn, ngừng nhắc và thông báo sinh viên. Hết hạn không chuyển PĐT.
- Độ dài hiệu lực cấp 1 được lưu cùng đơn khi gửi. Đổi biến môi trường rồi khởi động lại backend không làm thay đổi thời hạn của đơn đã tồn tại, kể cả khi đơn vẫn chờ engine tiếp nhận. Các email nhắc dùng độ dài hiệu lực đã lưu của token đầu tiên.
- Timer cấp 1 dùng thời điểm tuyệt đối từ expiry của token. Các mốc của email nhắc được neo vào thời điểm phát hành token đầu tiên để việc hoàn tất job muộn hoặc broker khởi động lại không kéo dài mốc 24 giờ. Nếu mất kết nối quá lâu, khi phục hồi, engine xử lý các mốc đã qua; không tự động phê duyệt.
- Khi timer và quyết định hợp lệ đua nhau, timeout worker kiểm tra quyết định đã lưu trong PostgreSQL trước khi xoay token hoặc hết hạn. Quyết định được chấp nhận trước hạn không bị bỏ vì message đến chậm.

## Phục hồi và chống lặp

[`V2__workflow_dispatch.sql`](../../backend/src/main/resources/db/migration/V2__workflow_dispatch.sql) tạo `workflow_starts`, `workflow_commands`, `workflow_job_effects`:

- Đơn và quyết định được lưu bền trước khi gửi mạng. Engine mất kết nối thì dispatcher thử lại; không báo thành công thay cho kết quả chưa ghi nhận.
- Start message có `messageId=p1-start-{requestId}`, command message có `messageId=p1-command-{commandId}`, correlation key ổn định và TTL chống lặp **7 ngày**. Nếu broker đã nhận nhưng phản hồi bị mất, gửi lại trong cửa sổ này không tạo instance/quyết định thứ hai.
- TTL là cửa sổ broker giữ message để chống lặp, không phải cam kết giao dịch phân tán “exactly once” vô hạn. Khi thời gian gián đoạn vượt 7 ngày, bảo vệ bổ sung là process key trên đơn: instance có key khác bị worker hủy trước khi tạo tác động nghiệp vụ. Không tự xóa/sửa process key và các bảng dispatch để “gửi lại”.
- Mỗi service task lưu `job_key` và JSON kết quả cùng transaction với thay đổi nghiệp vụ. Sau khi DB commit nhưng ACK hoàn tất job bị mất, lần chạy lại trả đúng kết quả đã lưu, không gửi thêm email hoặc chốt lịch lần nữa. Advisory lock dùng cùng thứ tự với các API để tránh đảo thứ tự khóa.
- Mỗi lần chỉnh sửa tạo ID đơn/instance mới, giữ liên kết revision. Với đơn đã duyệt, lịch gốc còn hiệu lực cho đến khi revision hoàn tất xác nhận và xét duyệt và thay thế lịch trong một transaction. Engine cũ không được dùng lại để bỏ qua cấp 1.
- Job lỗi kỹ thuật được thử lại sau 5 giây. Log backend và `last_error`/`attempts` của dispatch cho biết lỗi; không lưu bí mật bearer trong log. Volume PostgreSQL và Camunda cần được giữ cùng nhau khi khôi phục môi trường.

Email là **outbox demo**, không gửi SMTP ra email VNU thật. Chỉ người nhận được xem nội dung chứa token. Việc email demo `FAILED` có thể thử lại không tạo thêm lịch, không thay đổi kết quả xét duyệt. API không tuyên bố đã tích hợp StudentHub chính thức.

## Kiểm tra môi trường

```powershell
docker compose ps
docker compose logs --tail=100 backend camunda
curl.exe http://localhost:8080/actuator/health
curl.exe http://localhost:9600/actuator/health/readiness
```

Camunda chỉ công khai cổng gRPC và health trên loopback. Không mở các cổng demo không xác thực này lên mạng công cộng. README hướng dẫn kiểm thử API và tài khoản demo.

## SLA PĐT hiện hành

Xem [THOI-GIAN-P1.md](../archive/THOI-GIAN-P1.md). Process bổ sung `pdt-sla.bpmn` dùng deadline tuyệt đối để nhắc sau 3 giờ và kết thúc yêu cầu chưa có quyết định sau 6 giờ làm việc, áp dụng cả model P1 cũ; không dùng timer lặp 24 giờ để quyết định SLA. Ngày lễ lấy từ `business_holidays`, không đặt lại deadline sau restart.
