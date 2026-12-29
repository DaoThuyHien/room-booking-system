# StudentHub Demo · Bàn giao, sử dụng và trả phòng V28

## Quy tắc tác nghiệp

- P2 mở nhận phòng 30 phút trước giờ bắt đầu và đóng ở mốc sớm hơn giữa giờ bắt đầu cộng 30 phút và giờ kết thúc. Lượt chưa nhận ở đúng hạn chuyển sang quá hạn, giải phóng lịch liên quan và áp dụng thông báo quá hạn nhận phòng hiện hành. Lượt đã bàn giao và lịch còn hiệu lực của các ngày khác được giữ lại. Flyway V28 điều chỉnh deadline các lượt cũ còn chờ.
- Nhân viên đối chiếu người nhận, xác nhận phòng đủ điều kiện an toàn và kiểm tra thiết bị. Ba điều kiện áp dụng khi nhận phòng, mở phòng ngày tiếp theo và bàn giao phòng thay thế. Ghi chú có thể để trống. Khi kiểm tra trả phòng, **Tốt** là mặc định và **Khác** cần mô tả. Xác nhận an toàn được ghi riêng.
- P3 dùng giờ kết thúc hiện hành, bao gồm gia hạn đã được duyệt. Đến giờ kết thúc, sinh viên chưa gửi ảnh thấy cảnh báo và hệ thống xếp một email nhắc cho lượt còn hiệu lực. Khoảng 15 phút tiếp theo dành cho gửi ảnh và trả phòng. Thời gian trả muộn được tính từ giờ kết thúc đến khi sinh viên gửi yêu cầu hợp lệ.
- Đúng hạn cuối, lượt còn thiếu ảnh tự kết thúc với kết quả **Không gửi minh chứng**. Không phát sinh email hoặc thông báo mới tại mốc này. Không ghi nhận biên bản kiểm tra hoặc xác nhận an toàn tự động. Nhân viên dùng thao tác ghi nhận kiểm tra thực tế ca trước để tiếp tục bàn giao ca sau. Lượt đã gửi hợp lệ tiếp tục được nhân viên kiểm tra dù quá hạn cuối.
- P2 hiển thị việc bàn giao còn phải xử lý. P3 hiển thị lượt đang sử dụng, sự cố/đổi phòng và lượt đang trong khoảng quá hạn trả phòng. P4 nhận lượt đã gửi yêu cầu trả phòng và giữ các kết quả đã kết thúc để tra cứu. Sự cố chưa giải quyết tiếp tục nằm trong danh sách xử lý phù hợp. Việc đóng/mở giữa các ngày liên tiếp thực hiện theo quy tắc hiện hành.
- Tải ảnh vẫn áp dụng các giới hạn hiện hành. Trong popup ảnh gốc, dùng nút hoặc con lăn để thu phóng, kéo để di chuyển ảnh, chụm hai ngón trên mobile và chọn **Đặt lại** để về 100%.

## Cập nhật trên Windows

1. Mở PowerShell tại checkout chính của `DaoThuyHien/room-booking-system`. Dán **nguyên khối** ở mục [Kiểm tra và sao lưu](../deployment/DIRECTORY-CLEANUP-WINDOWS.md#1-kiểm-tra-và-sao-lưu). Kết quả mong đợi là project `studenthub-p1`, PostgreSQL gắn volume chính và file `.dump` đọc được bằng `pg_restore`. Giữ nguyên cửa sổ PowerShell để dùng tiếp `$branch` và `Invoke-StudentHub`.
2. Dán **nguyên khối** bên dưới. Kết quả mong đợi là Git cập nhật fast-forward, backend `UP`, Flyway đã áp dụng đủ V1–V28 và HTTP 200 ở cổng 5173. Khối chỉ thay container backend và frontend. PostgreSQL và Camunda tiếp tục chạy.

```powershell
git pull --ff-only origin $branch
if ($LASTEXITCODE -ne 0) { throw 'Cập nhật nhánh thất bại.' }
git log -1 --oneline

Invoke-StudentHub build backend frontend
Invoke-StudentHub up -d --no-deps --no-build backend
$health = $null
for ($i = 0; $i -lt 60; $i++) {
    try { $health = Invoke-RestMethod 'http://localhost:8080/actuator/health' -TimeoutSec 3 } catch {}
    if ($health.status -eq 'UP') { break }
    Start-Sleep -Seconds 2
}
if ($health.status -ne 'UP') { throw 'Backend chưa UP. Xem log backend trước khi thử lại.' }
$versions = @(Invoke-StudentHub exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT version FROM flyway_schema_history WHERE success ORDER BY version::integer')
if (($versions -join ',') -ne ((1..28) -join ',')) { throw 'Kiểm tra lịch sử Flyway V1 đến V28.' }

Invoke-StudentHub up -d --no-deps --no-build frontend
if ((Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 10).StatusCode -ne 200) {
    throw 'Frontend chưa trả HTTP 200.'
}
Invoke-StudentHub ps
```

3. Mở `http://localhost:5173` và link chia sẻ hiện tại. Đối chiếu dashboard nhân viên, chi tiết một lượt ở P2 và hồ sơ trả phòng trước đó ở P4. Kiểm tra popup ảnh đã có và quyền truy cập. Dùng QA cô lập để thử bàn giao mới, trả muộn và hết hạn gửi ảnh. Nếu cần chẩn đoán riêng, chạy lệnh `Invoke-StudentHub logs --tail 100 backend camunda frontend`.
