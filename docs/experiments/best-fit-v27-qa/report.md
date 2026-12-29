# Experiment 01 · Best-Fit StudentHub

Nguồn **QA tổng hợp — không phải Windows**, trích tại QA fixture (cùng phiên bản/collation với nguồn QA). Kỳ yêu cầu bắt đầu 2026-12-07, dài 14 ngày. Snapshot SHA-256 `9340a72d0e6ea287ae1f5280894affa411ec992265468a281772fe6adb403e96`. Git `4808b103870a8b3442a5ea0b28fa766ab7130392`, build `f57f8d35f5ffcc8957eccd2a2b326265f07341c642faac7a3678291cf250d1ed`, SHA-256 mã đo `17c442abc6bb50d2fe4a9950d04efe46fe85469cbd0544e921bc3c0d2a875c39`. Máy điều phối Linux-6.18.64-x86_64-with-glibc2.41, Docker thấy 3 CPU, runtime Java 25, PostgreSQL 17.12, collation en_US.utf8. Dữ liệu gồm 8 phòng, 60 khoảng bận trong kỳ (24 lịch mượn), 1000/1000 yêu cầu nằm trong kỳ có dữ liệu TKB.

## Phương pháp

BookingService chạy trực tiếp qua entry point JVM, đọc snapshot Flyway V27 bằng hàm PostgreSQL khớp mã nguồn. Best-Fit nhận phòng đầu tiên trong nhóm `recommended` từ `rooms(..., recommend=true)`. API chỉ đánh dấu nhóm sức chứa nhỏ nhất trong tập hợp lệ; thứ tự thực tế trong nhóm là tầng, tòa, mã và ID. First-Fit lấy đúng tập phòng khả dụng từ đường gọi `recommend=false` và chọn theo thứ tự tầng, tòa, mã, ID cố định của PostgreSQL, với NULL sau cùng. Mỗi lần đo đối chiếu toàn bộ ID hợp lệ của hai đường gọi và kiểm tra cờ gợi ý, sức chứa và tính hợp lệ của phòng chọn. Hai đường gọi dùng cùng loại đại diện, bộ lọc lịch học/lịch mượn, khoảng đệm 15 phút và điều kiện phòng.

Seed `20261202`. Sinh 1000 yêu cầu độc lập một ngày, chọn đều ngày thứ Hai–thứ Bảy trong kỳ và mốc 30 phút hợp lệ trong 07:00–19:00. Độ dài chọn đều từ 1 đến 3 giờ theo bước 30 phút. Nhóm số người 10–30, 31–60, 61–100, 101–160 và 161–260 có xác suất 35%, 30%, 20%, 10%, 5%; số người chọn đều trong nhóm. Lớp, CLB và nhóm học thuật có xác suất 55%, 25%, 20%. Hai sinh viên tổng hợp đại diện cho quyền thông thường và quyền nhóm học thuật đã được xác nhận. Mốc nghiệp vụ cố định ở 00:00, ba ngày trước kỳ đo, để các yêu cầu đáp ứng quy tắc 48 giờ. Thời gian yêu cầu trong CSV lưu UTC.

Warm-up 100 yêu cầu riêng. Đo 3 vòng, xáo thứ tự yêu cầu theo seed và luân phiên đường gọi chạy trước. PostgreSQL cô lập giữ một snapshot đọc nhất quán; không giữ chỗ sau mỗi lần chọn. Các chỉ số phân bổ tính mỗi yêu cầu một lần; thời gian dùng toàn bộ 3000 quan sát cho mỗi phương pháp.

## Kết quả

| Chỉ số | First-Fit | Best-Fit |
|---|---:|---:|
| Tìm được phòng | 816 | 816 |
| Không tìm được phòng | 184 | 184 |
| Ghế dư trung bình | 55.287 | 25.140 |
| Tỷ lệ sử dụng sức chứa | 43.477% | 62.847% |
| Thời gian tổng trung bình (ms) | 1.516 | 2.214 |
| Thời gian tổng median (ms) | 1.381 | 2.129 |
| Thời gian tổng P95 (ms) | 2.052 | 3.265 |
| Số lựa chọn hợp lệ | 816 | 816 |

Best-Fit giảm **54.529%** ghế dư; tốt hơn **364**, bằng **452**, kém hơn **0** yêu cầu trên tập cùng được đáp ứng.

## Công thức và giới hạn

Ghế dư = sức chứa − số người. Ghế dư trung bình chia cho số yêu cầu có phòng. Tỷ lệ sử dụng = tổng số người / tổng sức chứa trên tập đó. Giảm ghế dư = (tổng ghế dư First-Fit − tổng ghế dư Best-Fit) / tổng ghế dư First-Fit. Mẫu số bằng 0 được ghi N/A (ô trống trong CSV). Hai phương pháp phải có cùng tập đáp ứng; công cụ dừng nếu điều đó sai. Các yêu cầu không tìm được phòng và kết quả bằng/kém đều được giữ.

Thời gian tổng = thời gian đường gọi service/JDBC + thời gian chọn phía JVM. Median là trung vị; P95 dùng phần tử hạng ceil(0,95 × N). `filter_reference` đo đường không gợi ý có lọc chung, kèm sắp xếp mặc định theo tên, truyền và ánh xạ dữ liệu. `select` đo bước chọn từ danh sách đã trả về, bao gồm lập chỉ mục ứng viên của First-Fit. Phép đo Best-Fit bao gồm cả xếp hạng SQL; không suy ra thời gian xếp hạng thuần bằng hiệu hai đường gọi. Kết quả không gồm HTTP, xác thực hoặc trình duyệt; lịch chiếu từ view sang bảng trong PostgreSQL cô lập nên số đo không đại diện độ trễ website chính.

Thực nghiệm một ngày và không cạnh tranh giữ chỗ; mẫu xác suất giả lập không ước lượng hành vi sinh viên. Ngoài khoảng TKB đã nhập, chỉ đánh giá theo dữ liệu đang có. Nếu ghi nguồn QA, dùng kết quả để kiểm chứng công cụ; cần chạy snapshot Windows cho số liệu thuyết trình về hệ thống đang triển khai.
