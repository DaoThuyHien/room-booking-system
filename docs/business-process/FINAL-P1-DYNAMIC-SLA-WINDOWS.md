# StudentHub Demo · SLA xác nhận và xét duyệt trên Windows

## Quy tắc P1

- Đăng ký trước ít nhất 48 giờ thực tế. Backend trả cảnh báo khi xác nhận sau 24 giờ sẽ để lại dưới 30 phút làm việc cho PĐT. Sinh viên có thể tiếp tục bằng cùng mã thao tác. Nếu xác nhận ngay mà cũng không còn đủ quỹ xét duyệt, backend từ chối.
- Hạn xác nhận là mốc sớm hơn giữa 24 giờ từ lần gửi thành công đầu tiên và mốc tính lùi 30 phút làm việc trước lượt đầu. Liên kết có tối đa 8 giờ, nhắc ở giờ 8 và 16 khi đơn và liên kết mới còn hiệu lực. Mail SMTP đầu mô tả hạn theo thời điểm gửi thành công của chính thư đó và ghi rõ mốc chặn tuyệt đối. Chi tiết hồ sơ cho biết giờ hạn trên hệ thống.
- Đồng hồ dùng múi giờ Việt Nam và chỉ tính thời gian PĐT làm việc từ 07:00 đến trước 17:00, thứ Hai đến thứ Bảy, trừ ngày nghỉ cấu hình. Xét duyệt kết thúc sau 10 giờ làm việc kể từ khi chuyển hồ sơ hoặc tại điểm kết thúc cơ hội làm việc cuối trước lượt đầu, tùy mốc nào đến trước. Nhắc ở giờ làm việc thứ 3, 6 và 9 nếu còn hiệu lực. Khi còn trên 0 và tối đa 3 giờ làm việc, website hiện **GẤP** và ghi một thông báo website cho mỗi tài khoản PĐT. FIFO tiếp tục áp dụng.
- Hạn là mốc loại trừ. Ví dụ với lượt 07:00 thứ Hai, xác nhận phải được ghi trước 16:30 thứ Bảy. Chuyển hồ sơ đúng 16:30 vẫn có thể thực hiện nếu quyết định đã lưu hợp lệ trước hạn và còn đủ 30 phút. Nếu Camunda chuyển trễ hơn, giữ quyết định cấp 1 trong lịch sử và kết thúc hồ sơ trước khi vào hàng đợi PĐT. PĐT phải quyết định trước 17:00 thứ Bảy.
- V27 thêm các mốc và dấu đã gửi. Hồ sơ xét duyệt cũ còn hiệu lực dùng giờ chuyển gốc để tính lại. Đơn đã tới hạn cũ hoặc đã kết thúc không mở lại. Link cũ giữ nhịp phát hành đã lưu và bị chặn tại hạn an toàn. Đối soát trong backend tiếp tục xử lý mốc đến hạn nếu phiên bản workflow cũ hoặc broker chưa chạy kịp. Luồng Quick Demo vẫn dùng thời lượng cấu hình riêng.

## Cập nhật

Mở PowerShell tại checkout chính. Chạy [khối kiểm tra repo, project Compose, volume và tạo bản sao lưu có kiểm tra bằng pg_restore](../deployment/DIRECTORY-CLEANUP-WINDOWS.md#1-kiểm-tra-và-sao-lưu). Giữ cửa sổ đó để tiếp tục dùng hàm `Invoke-StudentHub` và biến `$branch`.

```powershell
git pull --ff-only origin $branch
if ($LASTEXITCODE -ne 0) { throw 'Không cập nhật được nhánh.' }
git log -1 --oneline

Invoke-StudentHub build backend frontend
Invoke-StudentHub up -d --no-deps --no-build backend
$health = $null
for ($i = 0; $i -lt 60; $i++) {
    try { $health = Invoke-RestMethod 'http://localhost:8080/actuator/health' -TimeoutSec 3 } catch {}
    if ($health.status -eq 'UP') { break }
    Start-Sleep -Seconds 2
}
if ($health.status -ne 'UP') { throw 'Backend chưa UP.' }
$versions = @(Invoke-StudentHub exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT version FROM flyway_schema_history WHERE success ORDER BY version::integer')
if (($versions -join ',') -ne ((1..27) -join ',')) { throw 'Kiểm tra Flyway V1 đến V27.' }

Invoke-StudentHub up -d --no-deps --no-build frontend
if ((Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 10).StatusCode -ne 200) {
    throw 'Frontend chưa trả HTTP 200.'
}
Invoke-StudentHub logs --tail 100 backend
```

Đối chiếu log triển khai P1 và tình trạng Camunda, mở một hồ sơ đang chờ xác nhận để kiểm tra hạn, rồi kiểm tra danh sách và chi tiết PĐT. Dùng QA riêng để chạy tình huống thứ Bảy–thứ Hai, mô phỏng ngày nghỉ, ngắt Camunda và các mốc nhắc. Giữ nguyên cấu hình email, Dev Tunnels, TinyURL và các volume hiện có.

## Các mục cần đồng bộ trong tài liệu nghiệp vụ

| Tài liệu | Nội dung cần cập nhật |
| --- | --- |
| Phân tích TO-BE | Quy tắc tiếp nhận ba trường hợp, điều kiện 48 giờ, quỹ tối thiểu 30 phút, hạn và cửa sổ của liên kết, hạn PĐT, các mốc nhắc, GẤP và các nhánh quá hạn. |
| BPMN nghiệp vụ | Nhánh cảnh báo/tiếp tục hoặc chặn ở bước đăng ký, timer xác nhận tính từ lần gửi đầu, kiểm tra lại sau cấp 1, timer 3h/6h/9h và hạn xét duyệt tuyệt đối, nhánh GẤP cùng thông báo website. |
| Service Blueprint | Tác vụ sinh viên sau cảnh báo, hạn trên email và chi tiết, nhãn/thông báo PĐT, đối soát khi dịch vụ gián đoạn và luồng điều chỉnh sau quá hạn. |
