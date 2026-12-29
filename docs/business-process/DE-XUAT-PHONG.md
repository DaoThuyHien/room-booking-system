# 2C · Đề xuất phòng khả dụng

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Backend kiểm tra phòng theo tất cả các phiên sử dụng của yêu cầu bằng quy tắc P1 hiện tại. Trên tập phòng đã qua kiểm tra, mọi phòng có cùng sức chứa nhỏ nhất đều nhận `recommended: true` và lên đầu. Trong mỗi nhóm, backend xếp theo `floor_no` tăng dần, mã tòa, rồi mã phòng. Phòng chưa có số tầng đứng sau các phòng có số tầng trong cùng nhóm.

Form dùng `GET /api/rooms?recommend=true&startAt=…&endAt=…&attendees=…&bookingMode=…`, kèm `revisionOfId` khi điều chỉnh. Kết quả đã lọc và có thứ tự. Tham số `recommend` mặc định là `false` cho các lượt gọi danh mục hoặc kiểm tra lịch của PĐT. Tìm theo mã phòng hoặc tòa nhà lọc trên danh sách đã tải, giữ thứ tự và nhãn. Khi đổi thời gian, hình thức mượn hoặc số người, form bỏ kết quả và phòng đã chọn. Nhấn **Kiểm tra phòng khả dụng** để tải kết quả mới. Người dùng có thể tự chọn bất kỳ phòng nào trong danh sách.

Ảnh chụp từ Chrome với cơ sở dữ liệu thử. [Danh sách có phòng đề xuất và các phòng khác](../images/room-recommendation/recommendation-list.png) · [Các phòng đồng hạng khi lọc theo tòa](../images/room-recommendation/tied-rooms.png) · [Màn hình 390 px](../images/room-recommendation/recommendation-mobile.png)

## Cập nhật website chính trên Windows

Mở PowerShell ở thư mục repo với Docker Desktop đang chạy. Phiên bản 2C chỉ cập nhật ứng dụng và dùng PostgreSQL đã có từ 2B.

```powershell
git switch main
if ($LASTEXITCODE -ne 0) { throw "Không chuyển được sang main." }
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Cập nhật Git thất bại" }
git log -1 --oneline
docker compose up -d --build backend frontend
if ($LASTEXITCODE -ne 0) { throw "Khởi động website thất bại" }
```

Mở `http://localhost:5173` và vào form mượn phòng để kiểm tra. Khi đổi tiêu chí, nhấn nút tra cứu lại để xem nhóm đề xuất mới.

## Cập nhật website kiểm thử 2B

Dùng đúng project `studenthub-2b-demo` đã thiết lập ở 2B. Nếu cài lần đầu, hoàn tất [hướng dẫn thiết lập phòng và tài khoản thử 2B](DOI-TUONG-DAI-DIEN.md#chạy-thử-với-dữ-liệu-giả-lập-riêng) trước khi nạp fixture 2C. Fixture chỉ ghi vào cơ sở dữ liệu thử có hồ sơ `DEMO-2B-01`, thêm 17 phòng mô phỏng có tiền tố `ZZ-2C-` và hai buổi học kiểm thử. Chạy lại trong cùng tuần sẽ dùng lại các bản ghi. Chạy lại ở tuần khác bổ sung hai buổi thử theo mốc mới.

```powershell
$demo = @("-p","studenthub-2b-demo","-f","compose.yaml","-f","tools/demo/compose/compose.representative-demo.yaml")
docker compose @demo up -d --build backend frontend
if ($LASTEXITCODE -ne 0) { throw "Khởi động project thử thất bại" }
docker compose @demo cp tests/fixtures/room_recommendation_fixture.sql postgres:/tmp/room_recommendation_fixture.sql
if ($LASTEXITCODE -ne 0) { throw "Sao chép fixture 2C thất bại" }
docker compose @demo exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub -f /tmp/room_recommendation_fixture.sql
if ($LASTEXITCODE -ne 0) { throw "Xác minh project thử và fixture 2B" }
```

Mở `http://localhost:25174`, đăng nhập **Sinh viên Demo** và chọn **Mượn phòng học/hội trường**. Lấy ngày mới nhất của `ZZ-2C-BUSY` từ kết quả SQL và tra cứu 09:00–10:00 cho 30 người. Mọi phòng 35 chỗ hợp lệ có nhãn **Đề xuất**. Lọc theo `toa e3` hoặc `zz-2c-35b` để kiểm tra nhãn. Đổi thành 36 người rồi tra cứu lại, phòng 45 chỗ được đề xuất. Các phòng khác vẫn chọn được.

### Chạy kiểm thử

Đặt `QA_DEMO_PASSWORD` theo [hướng dẫn chạy Playwright](../../tests/README.md) trong cùng cửa sổ PowerShell.

```powershell
py -3 tests/integration/room_recommendation.py --base-url http://localhost:28081
npm --prefix tests ci
Push-Location tests
npx playwright install chromium
Pop-Location
$env:BASE_URL = "http://localhost:25174"
node tests/browser/room_recommendation_ui.cjs
Remove-Item Env:\BASE_URL
```
