# StudentHub · Hệ thống mượn phòng học và hội trường

Đồ án Khoa học dịch vụ mô phỏng quy trình mượn phòng tại UET. Sinh viên gửi đơn, người phụ trách xác nhận, Phòng Đào tạo xét duyệt và nhân viên trực quản lý việc bàn giao, sử dụng và trả phòng. Đây là đồ án nhóm của Trương Thị Kim Ánh và Đào Thúy Hiền. Bản công khai chỉ chứa mã nguồn và tài liệu tại thời điểm bàn giao.

**[Tài liệu dự án](docs/README.md)** · [Chạy thử P1–P4](docs/deployment/DEMO-MODE.md) · [Service Blueprint](docs/business-process/README.md) · [ERD PostgreSQL](docs/database/README.md) · [Ảnh giao diện](docs/studenthub-ui/README.md)

| Giai đoạn | Chức năng |
| --- | --- |
| [P1 · Đăng ký và xét duyệt](docs/business-process/FINAL-P1-DYNAMIC-SLA-WINDOWS.md) | Đề xuất phòng theo Best-Fit, xếp thứ tự FIFO khi có cạnh tranh, tính hạn Dynamic SLA và kiểm tra xung đột trước khi chốt lịch. |
| [P2 · Bàn giao](docs/business-process/P2-BAN-GIAO.md) | Kiểm tra người nhận, an toàn phòng và tình trạng thiết bị. |
| [P3 · Sử dụng](docs/business-process/P3-SU-DUNG-PHONG.md) | Tiếp nhận yêu cầu gia hạn và xử lý sự cố. |
| [P4 · Trả phòng](docs/business-process/P4-TRA-PHONG.md) | Tiếp nhận minh chứng, ghi nhận quá hạn và hỗ trợ nhân viên hậu kiểm. |

**Chạy thử trên Windows** · Sau khi tải mã nguồn và mở Docker Desktop, dùng [hướng dẫn Quick Demo](docs/deployment/DEMO-MODE.md) để chạy với dữ liệu mẫu tại `http://localhost:15303`. Phần cài đặt bên dưới dành cho môi trường chính ở cổng 5173.

## Công nghệ

- React 19 + Vite, giao diện tiếng Việt và responsive.
- Java **25**, Spring Boot **4.0.0**, REST JSON, Spring Security, BCrypt.
- PostgreSQL **17**, Flyway; không dùng MySQL hoặc cơ sở dữ liệu trong bộ nhớ để đăng nhập.
- Camunda **8.8** / Zeebe, BPMN 2.0 thực thi và Java workers. Mỗi đơn có process instance riêng.
- Docker Compose: frontend, backend, PostgreSQL, Camunda. Các cổng phát triển chỉ bind `127.0.0.1`.

## Chạy trên Windows bằng Docker

Cài Git và Docker Desktop, bật WSL 2/Linux containers. Mở Docker Desktop và chờ Docker hoạt động. Nên dành ít nhất 6 GB RAM cho Docker và 10 GB đĩa trống. Chạy trong PowerShell:

```powershell
git clone https://github.com/DaoThuyHien/room-booking-system.git
cd room-booking-system
if (!(Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build -d
docker compose ps
docker compose logs -f backend
```

Lần đầu cần tải image và thư viện; đợi backend khởi động, Flyway tạo bảng và triển khai BPMN thành công. Nhấn `Ctrl+C` chỉ dừng xem log. Mở **http://localhost:5173**. Backend tại **http://localhost:8080**; kiểm tra bằng **http://localhost:8080/actuator/health**.

```powershell
# Dừng, giữ dữ liệu
docker compose down
# Khởi động lại, dữ liệu và quy trình vẫn nằm trong volumes
docker compose up -d
```

Không chạy `docker compose down -v` trừ khi bạn chủ động muốn xóa toàn bộ dữ liệu demo và trạng thái workflow của dự án này. Nếu cổng 5173/8080/5432/26500 bị chiếm, sửa cổng phía trái trong `compose.yaml`; nếu đổi cổng giao diện, cập nhật `PUBLIC_URL` tương ứng.

Nếu đã có bản sao dự án, lưu các thay đổi cục bộ trước khi chuyển sang `main`. Mở PowerShell tại thư mục dự án và chạy các lệnh sau để cập nhật, giữ nguyên volume.

```powershell
git fetch origin
git switch main
if ($LASTEXITCODE -ne 0) { throw "Không chuyển được sang main." }
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Không cập nhật được main." }
docker compose up -d --build
docker compose ps
docker compose logs --tail 80 backend
Start-Process "http://localhost:5173"
```

Flyway quản lý các thay đổi cơ sở dữ liệu đến V28. [Xem sơ đồ tổng quan](docs/database/README.md) · [Mở ERD đầy đủ 59 bảng (PDF)](docs/database/ERD-full.pdf).

Trước khi tra cứu phòng trên máy mới, nhập hai tệp nguồn theo [hướng dẫn dữ liệu học kỳ](docs/database/NHAP-DU-LIEU.md).

## Tài khoản demo

Để trình diễn trên website chính, cài bộ hồ sơ và quyền đại diện theo [hướng dẫn tài khoản demo 2D](docs/deployment/TAI-KHOAN-DEMO.md).

Hướng dẫn bật Gmail SMTP hoặc dùng hộp thư demo của P1 nằm tại [Email SMTP P1](docs/deployment/EMAIL-SMTP-P1.md).

Tất cả có mật khẩu **`Demo@123456`** và được tạo trong PostgreSQL với mật khẩu BCrypt. Đây là tài khoản nội bộ của ứng dụng, không đăng nhập vào email VNU thật.

| Vai trò | Email | Thông tin |
| --- | --- | --- |
| Sinh viên | `demo@vnu.edu.vn` | Sinh viên Demo · `SV-DEMO-01` |
| CVHT | `cvht.demo@vnu.edu.vn` | Xác nhận đơn đại diện lớp demo |
| Chủ nhiệm CLB | `clb.demo@vnu.edu.vn` | Xác nhận đơn đại diện CLB demo |
| Phòng Đào tạo | `pdt.demo@vnu.edu.vn` | Xét duyệt đơn đã được xác nhận cấp 1 |
| Nhân viên phòng chờ giảng | `staff.demo@example.invalid` | Tra cứu lịch phòng theo ngày |

## Kiểm thử thủ công toàn bộ P1

Hướng dẫn sao lưu trước V12, chạy demo với database riêng và sử dụng ba lựa chọn có tại [Đối tượng đại diện](docs/business-process/DOI-TUONG-DAI-DIEN.md).

1. Đăng nhập sinh viên. Vào **Thủ tục hành chính → Tạo yêu cầu**, chọn loại **Mượn phòng học / hội trường**.
2. Chọn Lớp, Câu lạc bộ hoặc Khác. Form tự điền GVCN theo hồ sơ đăng nhập, hoặc nhận thông tin người xác nhận để kiểm tra với phân công của đơn vị. Điền mục đích, số người và hình thức mượn (một ngày, nhiều ngày liên tiếp hoặc khung giờ cố định mỗi ngày). Buổi đầu **cách hiện tại tối thiểu 48 giờ**. Mỗi buổi thuộc 07:00–19:00 giờ Việt Nam, khoảng ngày từ đầu đến cuối phải không chứa Chủ nhật. Kiểm tra danh sách ngày và giờ trong mục **Lịch sử dụng dự kiến**.
3. Tra cứu, chọn phòng khả dụng, kiểm tra và gửi. Mở chi tiết đơn để xem mã, trạng thái, tiến trình, lịch sử và process instance Camunda. Tra cứu và đơn chờ chưa giữ phòng.
4. Đăng nhập CVHT hoặc Chủ nhiệm CLB tương ứng. Ở chi tiết đơn, chọn **Mở liên kết từ hộp thư demo**, rồi chọn xác nhận hoặc từ chối. Token cần đúng người nhận và chỉ dùng một lần.
5. Đăng nhập PĐT. Chọn đơn đã xác nhận cấp 1 trong hàng đợi để xét duyệt. Từ chối phải ghi lý do. Chỉ sau khi worker kiểm tra và ghi lịch thành công, đơn mới có trạng thái đã duyệt.
6. Đăng nhập sinh viên để xem kết quả. Đơn bị từ chối có thể sửa và gửi lại; phải qua xác nhận cấp 1 lại. Hủy đơn hợp lệ sẽ có lịch sử và thông báo.

Nên dùng hai trình duyệt hoặc cửa sổ riêng tư để thử nhiều vai trò cùng lúc. Giao diện không tự cấp quyền hoặc cập nhật trạng thái nghiệp vụ thay backend.

## Quy tắc và xử lý ngoại lệ

[P1 theo V27](docs/business-process/FINAL-P1-DYNAMIC-SLA-WINDOWS.md) dành ít nhất 30 phút làm việc để chuyển hồ sơ hợp lệ. Phòng Đào tạo có tối đa 10 giờ làm việc để xét duyệt. Xem [quy tắc P2–P4 theo V28](docs/business-process/P234-DEADLINES-WINDOWS.md) để xác định hạn nhận phòng và gửi minh chứng.

[Đặc tả ban đầu của P1](docs/business-process/P1-NGHIEP-VU.md) lưu lại quá trình thiết kế. Khi có khác biệt về thời gian, dùng các quy tắc V27 và V28 ở trên.

- Kiểm tra phía server: quyền đại diện, người xác nhận, đủ thông tin, hạn 48 giờ khi gửi/sửa, giờ/ngày hoạt động, sức chứa, trạng thái phòng, lịch học/lịch đổi phòng/lịch đã chốt và đệm 15 phút. Đúng 15 phút được chấp nhận.
- Hạn xác nhận cấp 1 là mốc sớm hơn giữa 24 giờ sau lần gửi thành công đầu tiên và mốc bảo đảm còn 30 phút làm việc cho Phòng Đào tạo.
- Chốt lịch kiểm tra lại dữ liệu trong transaction chống xung đột. Hạn 48 giờ không được áp lại ở thời điểm duyệt.
- Sửa đơn phải khởi tạo lượt xác nhận/xét duyệt mới. Khi điều chỉnh đơn đã duyệt, lịch cũ giữ nguyên cho đến khi điều chỉnh được chốt an toàn. PĐT không có quyền tự hủy/ghi đè lịch đã duyệt.
- Khi lịch học mô phỏng thay đổi gây xung đột sau khi đã duyệt, hệ thống lưu cảnh báo chờ phối hợp, bảo toàn lịch đã chốt; không ghi nhận hai lịch chiếm dụng xung đột là hợp lệ. PĐT có thể bố trí lịch học thay thế tại bảng xung đột trong trang xét duyệt. Phương án chỉ được ghi nhận khi phòng/giờ mới an toàn. Thay đổi lịch mượn vẫn cần chính sinh viên gửi điều chỉnh và được xét duyệt lại.

## Email demo và Camunda

Quick Demo dùng hộp thư nội bộ OUTBOX. Môi trường chính có thể cấu hình [SMTP](docs/deployment/EMAIL-SMTP-P1.md).

Model, workers, timer, cơ chế retry và liên kết đơn với process được mô tả trong [docs/architecture/CAMUNDA.md](docs/architecture/CAMUNDA.md). Compose dùng Zeebe standalone cho phát triển, không kèm Tasklist/Operate; thao tác người dùng thực hiện trên giao diện ứng dụng và được backend chuyển tới engine.

## Mã nguồn và kiểm thử

[Tra cứu backend theo P1–P4](backend/README.md) · [Tìm màn hình frontend](frontend/README.md)

```text
frontend/        React/Vite, giao diện StudentHub và REST client
backend/         Spring Boot, bảo mật, Flyway, nghiệp vụ và Camunda workers
docs/            Đối chiếu nghiệp vụ, kiến trúc workflow, kết quả kiểm thử
tests/           Kiểm thử tích hợp, trình duyệt, dữ liệu mẫu và thực nghiệm
tools/           Công cụ nhập dữ liệu, chạy demo và đo hiệu năng
compose.yaml     Môi trường phát triển Windows/Linux
```

Xem [danh mục công cụ](tools/README.md) để chạy demo, nhập dữ liệu hoặc thực nghiệm. Các tệp Compose bổ sung nằm trong [tools/demo/compose/](tools/demo/compose/).

Xem [mục lục kiểm thử P1–P4](tests/README.md) để chọn kịch bản và chuẩn bị môi trường. Trong cơ sở dữ liệu QA trống, CI nạp lần lượt `tests/fixtures/p1_fixture.sql` và `tests/fixtures/representative_fixture.sql` trước khi chạy REST P1.

```powershell
python tests/integration/api_p1.py
```

Lệnh tạo dữ liệu thử có tên riêng trong cơ sở dữ liệu demo. Cách thử timer nhanh, các kiểm thử đã chạy và giới hạn xác minh được ghi tại [docs/testing/KIEM-THU.md](docs/testing/KIEM-THU.md). GitHub Actions kiểm tra build, REST, trình duyệt và timer với PostgreSQL/Camunda thật khi push hoặc mở pull request.

Chạy ngoài Docker cần Node 22, Java 25 và Maven 3.9; PostgreSQL/Camunda vẫn có thể chạy qua `docker compose up -d postgres camunda`. Xem biến môi trường trong `.env.example` và `backend/src/main/resources/application.yml`. Trong `frontend`, chạy `npm ci` rồi `npm run dev`; Vite proxy `/api` tới backend cổng 8080.

Với PowerShell, khởi động backend ngoài Docker như sau (cấu hình PostgreSQL mặc định của Compose):

```powershell
$env:DATABASE_PASSWORD = "studenthub_local_demo"
cd backend
mvn clean verify
java -jar target/studenthub-booking-1.0.0.jar
```

Kiểm thử trình duyệt cần stack QA với timer mặc định và biến `QA_DEMO_PASSWORD` của tài khoản thử.

```powershell
cd tests
npm ci
npx playwright install chromium
npm test
```

Ảnh chụp từ kiểm thử nằm trong `test-results/ui` của thư mục hiện tại. Có thể đặt `BASE_URL` hoặc `BROWSER_PATH` nếu dùng cổng/trình duyệt khác.
