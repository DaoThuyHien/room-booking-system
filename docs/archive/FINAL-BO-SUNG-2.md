# StudentHub Demo · Card sinh viên và danh mục thiết bị minh họa

## Phạm vi

Các card P2–P4 trước đây dùng `create-panel`. Các rule dành cho biểu mẫu trong `reference.css` và `portal.css` ghi đè lên viền và bo góc của `panel`. **Thông tin đăng ký**, **Thông tin nhận phòng**, **Ủy quyền nhận phòng**, **Thông tin sử dụng phòng** và **Trả phòng** nay dùng chung `RequestInfoCard`, `panel detail-info`, `panel-heading` và `InfoField`. Thao tác ủy quyền dùng ô trống nếu chưa có người nhận thay. Các thao tác trong phiên sử dụng chỉ mở biểu mẫu tương ứng khi bấm. Ảnh minh chứng dùng luồng P4 hiện có.

Danh sách tra cứu phòng của sinh viên ẩn trường ghi chú nguồn dữ liệu. Phần thiết bị hiển thị một đoạn tên lấy từ API và dùng dấu phẩy. Chọn phòng vẫn qua nút radio. Nút **Tiếp theo** trước đây chỉ chuyển focus đến ghi chú gửi đơn, nên đã bỏ. Quy tắc tra cứu lại và nút **Gửi yêu cầu đăng ký** giữ nguyên.

Flyway V22 thêm cờ `room_equipment.demo_catalog` có mặc định `false`. Đây là metadata cho nguồn danh mục, không phải một lượt kiểm kê. Công cụ opt-in tính số lượng minh họa theo sức chứa, chỉ xét phòng còn trong danh mục và được phép mượn. Công cụ bỏ qua toàn bộ phòng đã có danh mục do người dùng quản lý hoặc đã có kiểm kê. Thuộc tính `actualCount`, người kiểm kê và thời điểm kiểm kê vẫn để trống cho dữ liệu mới. API dùng số lượng minh họa để tính trạng thái khi chưa có kiểm kê và gắn nhãn **Minh họa**. Kiểm kê thật ưu tiên trong tính trạng thái. Khi PĐT lưu số lượng danh mục, giá trị đó trở thành danh mục do người dùng quản lý. Biên bản cũ không đổi.

## Cập nhật Windows

Chạy tại thư mục repo và đúng project Compose của website chính. Mặc định database và user PostgreSQL đều là `studenthub`. Nếu cấu hình cục bộ dùng tên khác, thay tên tương ứng trong các lệnh sau.

1. **Sao lưu và cập nhật mã.** Chạy **nguyên khối** mục 1 trong hướng dẫn Windows. Kết quả mong đợi là file dump đã qua `pg_restore --list` trong `.data`, nhánh `studenthub-p1-p2-recovered` được tiến nhanh đến remote và HEAD khớp với commit đã fetch. Dừng nếu backup, fetch hoặc fast-forward lỗi. Quy trình bao gồm các thay đổi FINAL trước nếu Windows đang chạy bản cũ. [Lệnh PowerShell sao lưu và cập nhật](../testing/P3A-QA-WINDOWS.md#1-sao-lưu-và-kiểm-tra-nhánh)
2. **Build và nâng cấp.** Chạy **nguyên khối** mục 2 trong hướng dẫn. Tiếp tục khi backend báo `UP`, có V1–V22 thành công và frontend trả `200`. Nếu có lỗi, giữ volume và xem log backend, PostgreSQL hoặc frontend theo hướng dẫn. [Lệnh PowerShell build và kiểm tra](../testing/P3A-QA-WINDOWS.md#2-build-và-kiểm-tra-dịch-vụ)
3. **Preview dữ liệu thiết bị.** Dán **nguyên khối** bên dưới để xem số phòng được phép mượn, số phòng được bảo vệ và số dòng có thể thêm. Với bộ nguồn đầy đủ, dự kiến `authorized_rooms` là 83. Cả năm phòng trọng tâm phải xuất hiện ở bảng trạng thái. Tiếp tục nếu phạm vi và kết quả phù hợp. Nếu số phòng khác hoặc có `NOT_AUTHORIZED_OR_NOT_FOUND`, xác nhận project và danh mục đang dùng trước khi Apply. Preview rollback và không ghi vào danh mục.

   ```powershell
   docker compose cp tools/demo/sql/setup_equipment.sql postgres:/tmp/studenthub-setup-equipment.sql
   if ($LASTEXITCODE -ne 0) { throw 'Không chép được công cụ thiết bị.' }
   docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Preview -U studenthub -d studenthub -f /tmp/studenthub-setup-equipment.sql
   if ($LASTEXITCODE -ne 0) { throw 'Preview thất bại. Kiểm tra project, database và Flyway V22.' }
   ```

4. **Apply và Verify.** Chạy **nguyên khối** sau khi Preview đạt. Apply báo số phòng và dòng thêm cùng `COMMIT`. Verify báo `entries_in_plan = 0`. Với 107-A, 201-A, 202-A, 203-A và 301-A, trạng thái mong đợi là `DEMO_CATALOG_READY` hoặc `EXISTING_CATALOG_OR_INSPECTION`. Khi có lỗi, dừng và xem thông báo PostgreSQL. Có thể chạy lại sau khi xử lý nguyên nhân. Apply lặp lại trên cùng dữ liệu thêm 0 dòng.

   ```powershell
   docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Apply -U studenthub -d studenthub -f /tmp/studenthub-setup-equipment.sql
   if ($LASTEXITCODE -ne 0) { throw 'Apply thất bại. Xem lỗi PostgreSQL và giữ bản sao lưu.' }
   docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Verify -U studenthub -d studenthub -f /tmp/studenthub-setup-equipment.sql
   if ($LASTEXITCODE -ne 0) { throw 'Verify chưa đạt. Kiểm tra các dòng còn trong kế hoạch.' }
   ```

5. **Kiểm tra trên trình duyệt.** Mở website và tra phòng, thử mở danh mục 107-A, rồi kiểm tra cùng phòng bằng tài khoản PĐT và nhân viên. Nếu CLB Demo hiện có lỗi phân công, dùng **Verify** ở hướng dẫn lần 1 để chẩn đoán trước khi chạy Apply. Sinh viên điền tay **Chủ nhiệm CLB Demo** và `clb.demo@vnu.edu.vn`. Dataset và ba hồ sơ lịch sử vẫn dùng bản hiện tại. [Xác minh CLB Demo](FINAL-BO-SUNG.md#cập-nhật-windows)

## Ảnh Chromium trên QA

| Luồng | Ảnh website thực thi |
| --- | --- |
| Nhận phòng | [Trước](../images/final-supplement-2/student-before.webp) · [Thông tin đăng ký và nhận phòng trong cùng hồ sơ](../images/final-supplement-2/student-reception.webp) · [Ủy quyền nhận phòng](../images/final-supplement-2/student-authorize.webp) · [Đơn nhiều ngày trên mobile](../images/final-supplement-2/student-multi-mobile.webp) |
| Sử dụng và trả phòng | [Đang sử dụng](../images/final-supplement-2/student-in-use.webp) · [Chọn tệp minh chứng](../images/final-supplement-2/student-upload.webp) · [Hồ sơ trả phòng hoàn tất](../images/final-supplement-2/student-completed.webp) |
| Tra cứu phòng | [Danh sách và thiết bị thu gọn](../images/final-supplement-2/rooms-closed.webp) · [Một đoạn liệt kê](../images/final-supplement-2/rooms-open.webp) · [Tóm tắt phòng đã chọn](../images/final-supplement-2/rooms-selected.webp) |
| Thiết bị 107-A | [Phòng Đào tạo](../images/final-supplement-2/equipment-pdt.webp) · [Nhân viên kiểm kê](../images/final-supplement-2/equipment-staff.webp) |

## Kết quả kiểm thử

- QA tổng hợp mô phỏng 105 phòng. Trong 83 phòng được phép mượn, công cụ thêm **548 dòng cho 82 phòng**, bảo toàn 1 phòng đã có kết quả kiểm kê. Apply lần hai thêm 0 dòng. Verify đạt và không có dữ liệu minh họa trong 22 phòng ngoài phạm vi. Có dữ liệu cho đủ 107-A, 201-A, 202-A, 203-A và 301-A. Số lượng dòng trên Windows được tính lúc Preview theo sức chứa và dữ liệu có sẵn.
- Chromium đối chiếu card sinh viên với card đăng ký trong cùng hồ sơ ở desktop và mobile. Đã kiểm tra viền, bo góc, shadow, nền, icon, divider, padding tiêu đề và cỡ chữ. Kiểm tra ủy quyền, ảnh và ba hồ sơ minh họa. Mã băm của bản ghi hồ sơ, snapshot bàn giao, kiểm tra trả phòng và ảnh minh họa trên QA khớp trước/sau.
- REST P1 20/20, Maven 54/54, frontend 14/14 và production build đạt. Kiểm tra ghi kiểm kê và sửa danh mục qua API xác nhận nguồn minh họa không ghi đè kết quả thật. Sáu nhóm Camunda P1–P4 đạt trên Demo Mode. QA SMTP chỉ dùng địa chỉ và máy nhận thư thử cục bộ.
- Phát hiện một lỗi có sẵn ngoài phạm vi UI và thiết bị trong Demo Mode. Lịch đặt liên tục qua nửa đêm có thể tạo hai khoảng đệm tự chồng lấn khi chốt lịch. Đã xác minh UI đơn liên tục ba ngày trên QA dùng quy tắc thông thường và luồng nhiều phiên `DAILY_WINDOW` trên Demo Mode. Lỗi chốt lịch trong Demo Mode này cần một thay đổi nghiệp vụ riêng nếu muốn sửa.
