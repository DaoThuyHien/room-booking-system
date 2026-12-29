# Thực nghiệm 02 · Dynamic SLA

Mô phỏng ghép cặp **1000 kịch bản**, seed **20261202**. Mỗi kịch bản dùng cùng giờ gửi đơn, gửi email, phản hồi, độ trễ bàn giao workflow và thời gian phản hồi PĐT cho cả hai phiên bản. Đây là dữ liệu tổng hợp.

| Kết quả | V26 | V27 |
|---|---:|---:|
| Chuyển vào hàng đợi PĐT | 756 | 601 |
| Chuyển khi còn dưới 30 phút | 214 | 0 |
| Chuyển khi không còn giờ làm việc | 130 | 0 |
| Chuyển với đủ ít nhất 30 phút | 542 | 601 |
| Bị chặn khi đăng ký | 0 | 119 |
| Hết hạn xác nhận | 244 | 257 |
| Có xác nhận nhưng bị chặn trước PĐT | 0 | 23 |
| Hết hạn sau khi đã vào hàng đợi PĐT | 541 | 231 |
| Được xét duyệt thành công trong mô phỏng | 215 | 370 |
| Chuyển khi còn dưới 30 phút / số đã chuyển | 28.31% (214/756) | 0.00% (0/601) |
| Chuyển khi còn dưới 30 phút / toàn mẫu | 21.40% | 0.00% |
| Được xét duyệt / toàn mẫu | 21.50% (215/1000) | 37.00% (370/1000) |

V27 thay đổi **-214 hồ sơ chuyển PĐT với dưới 30 phút** và **+155 hồ sơ xét duyệt thành công**. Hết hạn xác nhận thay đổi +13 hồ sơ. Trong từng cặp, 165 hồ sơ chỉ thành công ở V27 và 10 hồ sơ chỉ thành công ở V26. Tính riêng kết quả xử lý ở PĐT và kết quả chặn trước PĐT.

## Cách mô phỏng

- Bốn nhóm luân phiên gồm thời gian tổng hợp, sáng thứ Hai, sát các ngày nghỉ tổng hợp và quỹ xét duyệt quanh biên 30 phút. Lịch làm việc theo giờ Việt Nam, 07:00–17:00 (loại trừ 17:00), thứ Hai–thứ Bảy. Ngày nghỉ giả lập gồm 2026-12-24, 2026-12-25, 2027-01-01, 2027-01-02, 2027-01-04.
- Đăng ký ít nhất 48 giờ trước lượt đầu. Mỗi hồ sơ lấy một lượt, không trùng phòng và được phân công người xác nhận hợp lệ. Sinh viên chọn tiếp tục nếu gặp cảnh báo.
- V26 tính 24 giờ từ phát hành link đầu, giả định bắt đầu ngay sau đăng ký, rồi chuyển mọi quyết định hợp lệ đến PĐT. SLA 6 giờ làm việc. API PĐT vẫn yêu cầu quyết định trước giờ sử dụng và trong giờ làm việc.
- V27 tính 24 giờ từ gửi email đầu thành công và chặn tại hạn an toàn. Quyết định cấp 1 trước hạn có thể đến workflow trễ. Chuyển khi còn ít nhất 30 phút làm việc. SLA lấy mốc sớm hơn giữa 10 giờ làm việc và cơ hội cuối trước lượt sử dụng.
- Phản hồi cấp 1 đo từ giờ gửi thành công dự kiến, giả định dùng link mới nhất nếu đã tới mốc 8h hoặc 16h. PĐT phản hồi một lần sau thời lượng làm việc đã sinh, chuyển sang lần mở cửa tiếp theo nếu rơi đúng giờ đóng cửa. Hạn là mốc loại trừ. Hồ sơ có xác nhận hợp lệ nhưng không đủ quỹ khi chuyển được tính là chặn trước PĐT, dù backend V27 ghi trạng thái `REVIEW_EXPIRED`.
- Giờ dự kiến của email và các tác vụ đã được sinh sẵn. Không mô phỏng sự thay đổi hành vi do cảnh báo, nhắc hạn hoặc nhãn GẤP, việc từ chối chủ động, cạnh tranh FIFO, SMTP lỗi vĩnh viễn, tải thật và năng lực phòng. Kết quả thành công là kết quả có điều kiện theo các giả định trên.

## Mã nguồn đối chiếu

- V26 `d87d77064050c3df6f6cc2a01ae3628f78c28f3b`. SHA-256 của BookingService và BusinessCalendar: `0fbfd47b11c7dd77f374041482da2a05f7a354c8ecbe674d1e91062d8562a290`.
- V27 `4838917b249d9e1bb2340daf2c4667831d49d7db`. SHA-256 của BookingService và BusinessCalendar: `3358d69aececd03f3d6d8ed95ec1e60501317d016d3906fe9e618fbd255b60da`.

Đây là mô hình kiểm thử quy tắc nghiệp vụ từ hai commit, không phải phép đo tải HTTP hay dữ liệu vận hành. Tệp `requests.csv` chứa các đầu vào và đầu ra ghép cặp để kiểm tra lại.
