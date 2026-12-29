# P3 · Sử dụng phòng, gia hạn và xử lý sự cố

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

P3 dùng giờ nghiệp vụ `Asia/Ho_Chi_Minh`. Căn cứ nghiệp vụ là BR29–BR32, BR36–BR40, ALT11, EX06, EX07, EX11, EX13 và các mục 9.3, 10.2, 10.5 của TO-BE Final. Điểm tiếp nhận trả phòng dựa trên BR33–BR35. Các quyết định P1/P2 và 02A–02E tiếp tục áp dụng.

## Phiên sử dụng và lịch

- Một phiên được khởi tạo khi P2 đã ghi biên bản và lượt chuyển sang `IN_USE`. Nhận đúng hoặc muộn trong hạn khởi tạo ngay. Nhận sớm chờ worker `p2.begin-use`. Đối soát các lượt đang sử dụng và khóa chính theo phiên bảo đảm cùng một phiên chỉ khởi tạo một lần, kể cả khi backend hoặc broker khởi động lại.
- `SINGLE_DAY` có một phiên. `DAILY_WINDOW` có một lượt bàn giao riêng cho mỗi ngày. `CONSECUTIVE_DAYS` giữ một lượt bàn giao và các phiên theo ngày. Phiên tiếp theo chỉ bắt đầu P3 khi nhân viên ghi nhận mở ngày theo quy tắc P2. Đóng và kiểm tra giữa các ngày kết thúc workflow của phiên đó. Gửi trả phòng hoặc dừng vì mất an toàn chuyển riêng phiên bị ảnh hưởng sang chờ kiểm tra. Trong lúc chờ kiểm tra, ca sau chưa đủ điều kiện bàn giao. Lịch các phiên còn lại giữ nguyên.
- `booking_sessions` giữ mốc đã phê duyệt. `room_calendar.end_at` và `occupied_until` là giới hạn thực tế sau gia hạn. Khi chưa hoàn tất việc tiếp nhận lại phòng, hệ thống vẫn giữ lịch và điều kiện chặn bàn giao dù đã qua giờ sử dụng.
- Gia hạn chỉ áp dụng khi phiên đang sử dụng và còn trong khung giờ có hiệu lực. Người đăng ký chọn giờ mới sau giờ hiện tại của lịch, tối đa 19:00 trong cùng ngày. Backend kiểm tra sức chứa, tình trạng phòng, lịch học phần, lịch mượn, các phiên liên quan và khoảng đệm 15 phút. Lịch và kết quả được ghi cùng giao dịch dùng khóa chung với P1/P2. Mã thao tác UUID hỗ trợ gửi lại an toàn. Có thể gia hạn nhiều lần khi vẫn đủ điều kiện.

## Sự cố và phân quyền

Sinh viên đăng ký xem và thao tác trên lượt của mình. Nhân viên phòng chờ giảng kiểm tra, phân loại và xử lý sự cố. CVHT và Chủ nhiệm CLB giữ phạm vi P1. Quyền nhận phòng thay theo ủy quyền P2 giữ nguyên phạm vi P2.

Sự cố nhỏ ghi nhận hiện trạng, kết quả khắc phục hoặc đơn vị hỗ trợ và tình trạng thiết bị. Phiên vẫn ở `IN_USE`. Với sự cố an toàn, nhân viên ghi việc dừng sử dụng và ứng phó trong một thao tác. Hệ thống chặn phòng ngay và báo PĐT qua website. PĐT khóa phòng, có danh sách các booking bị ảnh hưởng và thông báo cho nhân viên trực. Các lịch đã chốt khác vẫn còn hiệu lực.

Nhân viên tìm phòng cho thời gian còn lại của phiên, ghi đề xuất và quyết định thực tế của người mượn. Nếu đồng ý, hệ thống kiểm tra lại và giữ lịch phòng mới, trạng thái phiên là `AWAITING_HANDOVER`. Chỉ sau kiểm tra và xác nhận của nhân viên thì hệ thống ghi biên bản mới và tiếp tục `IN_USE` ở phòng mới. Xung đột phát sinh khiến phương án được trả lại bước tìm phòng. Phòng cũ vẫn bị khóa đến khi PĐT xác nhận đã an toàn. Từ chối hoặc không còn phòng phù hợp kết thúc sớm và chuyển phiên sang chờ kiểm tra trả phòng.

Thông báo dùng cơ chế hiện hành và khóa chống trùng theo thao tác. Sinh viên nhận email phù hợp. PĐT và nhân viên nhận thông báo trên website. Cloud QA dùng `OUTBOX`.

## Ánh xạ BPMN

| Nguồn TO-BE | BPMN executable `studenthub-room-use` |
| --- | --- |
| `Activity_08qyhf7` | `P3_START` mở một instance trên phiên. `p3.bind` ghi process key và chặn instance lặp. Luồng chính chờ `room-return-requested` hoặc xác nhận đóng phòng giữa các ngày. |
| `Activity_13zpxu8` | Event subprocess không gián đoạn `HandleExtension` nhận `room-extension-requested`. Worker `p3.extension` đọc kết quả đã commit, gateway tách chấp nhận và từ chối. |
| `Activity_0cjdsea` | Event subprocess không gián đoạn `HandleIncident` nhận `room-incident-reported` cho báo cáo và diễn biến xử lý. Các thao tác người dùng và chuyển trạng thái được kiểm tra trong giao dịch backend. Worker `p3.incident` và gateway ghi nhận dừng sử dụng, tiếp tục tại phòng thay thế hoặc kết quả trung gian. |
| Chờ trả phòng thường hoặc kết thúc sớm | Cả hai dùng `room-return-requested`. Worker `p3.prepare-return` đánh dấu hồ sơ sẵn sàng cho P4 và luồng chính kết thúc. Hồ sơ sự cố chưa xử lý vẫn được lưu. |

PostgreSQL lưu thao tác trước khi phát broker message. Bộ dispatch gửi tuần tự theo phiên, có mã message ổn định. Worker xác nhận từng sự kiện và đối soát kết quả đã ghi. P1, P2 và quy trình SLA giữ process riêng. Xác nhận đóng phòng giữa các ngày là nhánh theo hành vi P2 hiện có, để P3 bám đúng phạm vi từng phiên/ngày.

## API và hợp đồng P4

Các endpoint cần Bearer token. Mọi thao tác POST nhận `operationId`. Phản hồi kiểm tra gia hạn hoặc đổi phòng có `outcome` và `message`.

| Endpoint | Dữ liệu và quyền |
| --- | --- |
| `GET /api/handovers/{handoverId}/use` | Phiên, giờ hiệu lực, trạng thái, báo cáo và kết quả dành cho chủ đơn, nhân viên, PĐT. Nhân viên và PĐT thấy lịch bị ảnh hưởng. |
| `GET /api/handovers/{handoverId}/use/{sessionId}/replacement-rooms?incidentId=…` | Danh sách phù hợp sau khi phòng đã được khóa. Nhân viên. |
| `POST /api/handovers/{handoverId}/use/{sessionId}/actions` | `EXTEND`, `REPORT`, `RETURN` cho chủ đơn. `CLASSIFY_MINOR`, `RESOLVE_MINOR`, `STOP_UNSAFE`, `PROPOSE`, `ACCEPT`, `DECLINE`, `NO_REPLACEMENT`, `HANDOVER_REPLACEMENT`, `ADD_SAFETY_EVIDENCE` cho nhân viên. `LOCK`, `CLEAR` cho PĐT. |

`RETURN` nhận ít nhất một ảnh PNG hoặc JPEG đã mã hóa base64. Mỗi ảnh tối đa 5 MB và 20 megapixel, tổng tối đa 20 MB. Giới hạn kỹ thuật áp dụng cho ảnh minh chứng của bản demo. Ngoại lệ mất an toàn cho phép dừng sử dụng ngay, ghi giờ dừng và liên kết sự cố. Nhân viên bổ sung nội dung biên bản hoặc dẫn chiếu minh chứng khi có thể thực hiện an toàn.

`room_use_returns` có một hồ sơ cho mỗi phiên. P4 đọc các hồ sơ có `workflow_ready_at`, đối chiếu phòng thực tế, giờ kết thúc hiệu lực, giờ thực tế, thời điểm gửi, ảnh từ `room_use_return_photos` hoặc ngoại lệ an toàn. Thiết bị và người nhận lấy từ `handover_records` hoặc lần bàn giao phòng thay thế trong `room_use_transfers`. P4 cần ghi nhận kiểm tra và tiếp nhận lại phòng, tính trễ theo giờ kết thúc thực tế, xử lý điều kiện bàn giao ca sau và tổng hợp hoàn tất toàn đơn. P3 chỉ ghi `RETURN_PENDING_INSPECTION`.

## Migration và chạy kiểm thử

V17 thêm bảng P3 và chuyển khóa ngoại của lịch sang mốc phê duyệt được giữ trong `room_calendar.booking_end_at`. Khóa chống trùng lịch và khoảng đệm vẫn áp dụng cho thời gian sử dụng thực tế. V18 giữ khoảng đệm sau khi gỡ khóa phòng cũ và bỏ qua lượt P2 lịch sử đã được đối chiếu trả phòng. V19 lưu danh sách ảnh minh chứng theo phiên. V1–V16 giữ nguyên. Nâng cấp Windows theo [HANDOVER](../archive/HANDOVER.md), sao lưu PostgreSQL, giữ volumes, rebuild backend và frontend, đợi backend khỏe rồi xác minh Flyway V19 trước khi mở website.

- Backend: `mvn -B verify`. Frontend: `npm ci`, `npm test` và `npm run build`.
- API: stack riêng tên `studenthub-p3-qa`, `EMAIL_MODE=OUTBOX`, nạp `tests/fixtures/p1_fixture.sql` và `tests/fixtures/representative_fixture.sql` trên database mới. Chạy `python tests/integration/p3_workflow.py --qa-compose <trình-gọi-Compose-QA> --restart`. Bài thử phê duyệt PĐT cần giờ làm việc. Có thể dùng đồng hồ dịch giờ trên bản build QA theo hướng dẫn P2. Các fixture đã duyệt có mốc gần thời điểm chạy dùng để kiểm tra hai cách bắt đầu P3.
- Trình duyệt: cài phụ thuộc Playwright trong `tests`, đặt `BASE_URL` của QA và truyền dòng JSON cuối do bài API in ra cho `node tests/browser/p3_browser.cjs '<JSON>'`. Có thể đặt `BASELINE_DIST` đến bản build 02E để so sánh ảnh dashboard, biểu mẫu và danh sách của sinh viên, cùng `UI_ARTIFACTS` để lưu ảnh QA ngoài repository.

QA Cloud đã đạt Maven 49/49, frontend 14/14 và production build, hồi quy REST P1 20/20 và hai kịch bản SLA 02E. Kiểm thử P3 đạt trên PostgreSQL, Camunda và OUTBOX, gồm phân quyền, gia hạn cạnh tranh, xử lý an toàn, đóng/mở theo ngày, tiếp nhận ảnh và retry qua restart. Chromium kiểm tra ba vai trò P3 trên desktop/mobile và sáu cặp ảnh màn hình sinh viên đối chiếu 02E. Flyway V1–V19 chạy được khi cài mới và khi nâng từ V16, giữ dữ liệu cũ. Windows và Gmail thật chưa được kiểm tra trực tiếp.
