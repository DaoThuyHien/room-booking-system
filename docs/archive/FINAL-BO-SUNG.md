# StudentHub Demo · Xét duyệt, CLB Demo và email

## Xét duyệt PĐT

Chi tiết hồ sơ chờ xét duyệt trả `reviewAvailability` cho PĐT. Giá trị `AVAILABLE` cho phép phê duyệt. `CONFLICT` chỉ ra các phiên và khung giờ xung đột đã kiểm chứng. `UNAVAILABLE` nêu điều kiện phòng khác chưa đáp ứng. `UNKNOWN` yêu cầu tải lại và khóa phê duyệt. Hồ sơ khác giữ dữ liệu theo phạm vi vai trò. Thao tác đọc và làm mới không ghi quyết định.

PĐT kiểm tra tóm tắt hồ sơ và lịch đầy đủ ở popup trước khi gửi quyết định. Khi từ chối vì trùng lịch, frontend gửi `{ "approved": false, "scheduleConflict": true }` đến `POST /api/requests/{id}/review`. Backend kiểm tra điều kiện và dựng lý do từ lịch thật. Nếu xung đột đã mất, API trả HTTP 409 và yêu cầu kiểm tra lại. Từ chối thông thường dùng trường `reason` bắt buộc.

Phê duyệt kiểm tra lại theo phòng, từng phiên, lịch học, lịch đã ghi, khoảng đệm 15 phút và lịch gốc của đơn điều chỉnh. Kiểm tra dùng quy tắc khả dụng đang có. Khi lịch chưa khả dụng, API trả lỗi trước khi ghi quyết định. FIFO, lock, ràng buộc chống chồng lấn và lần kiểm tra chốt lịch trong Camunda vẫn áp dụng. Nếu lịch thay đổi sau khi tiếp nhận quyết định, workflow có thể kết thúc ở `CONFLICT`. Giao diện trình bày kết quả không chốt được lịch cho cả sinh viên và PĐT.

## Cập nhật Windows

1. Mở PowerShell tại repo của website chính. Chạy **nguyên khối Sao lưu và kiểm tra nhánh**, rồi chạy **nguyên khối Build và kiểm tra dịch vụ** trong hướng dẫn. Bản cập nhật nhanh trên nhánh bàn giao bao gồm FINAL trước đó nếu máy còn ở bản cũ. Sau khi backend báo `UP`, frontend trả HTTP 200 và Flyway đạt mốc trong hướng dẫn Windows hiện hành, tiếp tục kiểm tra CLB. Nếu sao lưu, cập nhật Git hoặc Flyway lỗi, dừng tại bước đó và đọc mục xử lý lỗi tương ứng. [Lệnh PowerShell sao lưu và cập nhật](../testing/P3A-QA-WINDOWS.md#cập-nhật-website-chính)
2. Chạy **nguyên khối** dưới đây để Preview. Kết quả dự kiến là một hàng `CLB Demo`, chủ nhiệm và email demo, tổng CLB nguồn và `ROLLBACK`. Tiếp tục khi phân công đúng và số CLB nguồn là 23 với dataset đầy đủ. Nếu báo xung đột định danh hoặc phân công, kiểm tra bản ghi hiện tại trước khi Apply.

   ```powershell
   docker compose cp tools/demo/sql/setup_club.sql postgres:/tmp/studenthub-setup-club.sql
   if ($LASTEXITCODE -ne 0) { throw 'Không chép được công cụ CLB Demo.' }
   docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Preview -U studenthub -d studenthub -f /tmp/studenthub-setup-club.sql
   if ($LASTEXITCODE -ne 0) { throw 'Preview thất bại. Kiểm tra tài khoản demo và phân công hiện có.' }
   ```

3. Chạy **nguyên khối** sau khi Preview đạt. Apply dự kiến in `COMMIT`, Verify in đúng CLB, chủ nhiệm và số bản ghi nguồn. Nếu một lệnh thất bại, đọc lỗi và chỉ chạy lại sau khi đã kiểm tra đúng project, database và các tài khoản demo.

   ```powershell
   docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Apply -U studenthub -d studenthub -f /tmp/studenthub-setup-club.sql
   if ($LASTEXITCODE -ne 0) { throw 'Apply thất bại. Giữ nguyên dữ liệu và kiểm tra lỗi PostgreSQL.' }
   docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Verify -U studenthub -d studenthub -f /tmp/studenthub-setup-club.sql
   if ($LASTEXITCODE -ne 0) { throw 'Verify chưa đạt. Kiểm tra lại liên kết và quyền đại diện.' }
   ```

4. Mở website, đăng nhập sinh viên demo và tra **CLB Demo** trong mục đại diện câu lạc bộ. Nhập **Chủ nhiệm CLB Demo** và `clb.demo@vnu.edu.vn` vào hai ô còn trống. Hai tài khoản demo tiếp tục dùng mật khẩu hiện hành. Công cụ chỉ xử lý CLB demo và liên kết tương ứng. Dataset nguồn, hồ sơ minh họa và cấu hình Gmail SMTP dùng lại dữ liệu đang có.

## Email

Các thư mới giữ định danh vai trò trong tiêu đề và bộ nhận, MailPolicy, Outbox, allowlist, giới hạn liên kết và timer hiện hành. Sinh viên và Chủ nhiệm CLB được chào bằng “Chào bạn”. CVHT được chào bằng “Kính gửi Thầy/Cô” kèm tên. Email chốt lịch ghi cửa sổ nhận phòng từ bản ghi bàn giao. Thư từ chối trùng lịch nêu lý do đã lưu và hướng dẫn gửi lại. HTML và plain text cùng dựa trên nội dung Outbox, với nút mở liên kết cho thư xác nhận và HTML được escape. Thư lịch sử trong Outbox được giữ nguyên.

## Bằng chứng QA

- **Popup PĐT** · [Phê duyệt](../images/final-supplement/pdt-approve.webp) · [Đơn nhiều phiên trên mobile](../images/final-supplement/pdt-multi-mobile.webp) · [Từ chối thông thường](../images/final-supplement/pdt-reject.webp)
- **CLB Demo** · [Form đại diện với hai ô tự nhập](../images/final-supplement/club-form.webp) · [Lịch sử của Chủ nhiệm CLB](../images/final-supplement/club-history.webp)
- **Xung đột lịch** · [Cảnh báo và nút phê duyệt bị khóa](../images/final-supplement/pdt-conflict.webp) · [Popup từ chối với lý do chỉ đọc](../images/final-supplement/pdt-reject-conflict.webp) · [Hồ sơ CONFLICT lịch sử ở QA](../images/final-supplement/pdt-historical-conflict.webp)
- **HTML email QA** · [Sinh viên đặt phòng thành công](../images/final-supplement/mail-approved.webp) · [CVHT](../images/final-supplement/mail-advisor.webp) · [Chủ nhiệm CLB](../images/final-supplement/mail-club.webp) · [Từ chối do trùng lịch](../images/final-supplement/mail-rejected.webp) · [Bản mobile nền tối](../images/final-supplement/mail-rejected-mobile.webp)

QA cô lập đạt Maven 54/54, frontend 14/14, production build và REST P1 20/20. Sáu nhóm luồng Camunda P1–P4 chạy với dữ liệu tổng hợp. Đã kiểm tra hai sinh viên cùng khung giờ, trùng lịch học và khoảng đệm ở phiên cuối, thay đổi lịch sau khi mở chi tiết, lỗi 409 khi lịch đã được giải phóng, các đơn điều chỉnh, FIFO và hai cán bộ PĐT tổng hợp gửi đồng thời. Chủ nhiệm CLB đã xác nhận và từ chối qua liên kết hợp lệ. Bài SLA PĐT xác minh nhắc, hết hạn và đối soát qua khởi động lại Camunda. Bài thử Camunda xác nhận khi lịch học xuất hiện sau khi API nhận phê duyệt, kết quả là CONFLICT, 0 lịch mượn, 0 lượt bàn giao và 0 thư đặt phòng thành công.

Bộ nhận SMTP cục bộ xác minh nội dung MIME, hộp thư dùng chung, phiên bản liên kết nhắc, timer qua khởi động lại, allowlist, thử lại và chính sách loại email cho vai trò tác nghiệp. Các ảnh HTML được chụp trên Chromium với màn hình desktop sáng và mobile tối. Còn cần đối chiếu trên ứng dụng Gmail thật và website Windows. Ảnh CONFLICT dùng hồ sơ tổng hợp ở QA thay cho việc mở hồ sơ Windows.
