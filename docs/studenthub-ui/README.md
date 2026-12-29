# Đối chiếu giao diện StudentHub Demo

Ảnh chụp từ Chromium với API P1 thật, tài khoản sinh viên demo và tỷ lệ hiển thị 100%. Viewport desktop 1917 × 1031 px tương ứng vùng trang web trong ba ảnh tham chiếu, sau khi bỏ thanh trình duyệt và thanh tác vụ Windows. Kích thước tham chiếu được ước lượng từ ảnh, kích thước bản chạy được đo bằng Playwright.

| Màn hình | Thành phần đối chiếu | Bản chạy |
|---|---|---|
| Đăng nhập | Thẻ bên trái, ba nút xếp dọc và hai mã QR | Thẻ tại (187, 36), 576 × 828 px. Mỗi nút 504 × 55 px, mỗi mã QR 126 × 126 px |
| Tổng quan | Sidebar, header, banner và bốn thẻ | Sidebar 328 px, header 73 px. Banner tại (400, 144), 1429 × 432 px. Bốn thẻ cao 122 px nằm ngay dưới banner |
| Tạo yêu cầu | Tiêu đề trên nền xám, panel trắng, dropdown và khối hướng dẫn | Panel tại (373, 178). Dropdown 281 × 45 px, khối hướng dẫn tại (407, 298), 1415 × 83 px |

## Đăng nhập

![Trang đăng nhập](01-login.png)

Ba nút mở bộ chọn tài khoản demo. Các mã QR được tạo từ trang ứng dụng [Android](https://play.google.com/store/apps/details?id=vn.edu.uet.studenthub) và [iOS](https://apps.apple.com/vn/app/studenthub-uet/id6794261529). Logo được chuyển sang PNG từ [tệp UET logo.pdf](https://github.com/lam-thai-nguyen/Thesis-Latex-Template-FEMA-UET/blob/9ce9a1e5afb25a44bbe369ce3e298ea9be87ac3b/UET%20logo.pdf) cho bản demo học phần. Các cảnh phòng thí nghiệm và sinh viên là ảnh minh họa được tạo cho dự án. Họa tiết mạch, chữ UET và khung lục giác được dựng lại theo ảnh.

## Tổng quan

![Trang tổng quan](02-overview.png)

![Phần giữa Dashboard](dashboard-middle.png)

![Phần cuối Dashboard](dashboard-bottom.png)

Bốn thẻ thống kê nằm dưới banner. Ở viewport 1917 × 1031 px, cột Lịch học và Tin tức rộng 1065 px, cột GPA và Thao tác nhanh rộng 337 px, khoảng cách giữa hai cột là 27 px. Khối lịch với một buổi học cao 347 px, khối GPA cao 547 px.

Lịch học, GPA và tin tức dùng dữ liệu minh họa trong frontend. Đổi ngày để tra lịch, chọn điểm trên biểu đồ để xem GPA từng kỳ. Lịch học hôm nay dùng ngày hiện tại theo giờ Việt Nam. Thẻ Xem điểm số mở bảng GPA. Các thẻ Học phí, Tư vấn học vụ và Chương trình đào tạo cho biết phạm vi hỗ trợ của bản demo.


## Tạo yêu cầu

![Trang tạo yêu cầu](03-create.png)

Mở **Thủ tục hành chính → Tạo yêu cầu**, chọn **Mượn phòng học/hội trường**. Phần giấy chứng nhận minh họa có ghi rõ phạm vi. Nội dung hướng dẫn, tình trạng đơn và chức năng tra cứu phòng phản ánh bản demo học phần.

![Biểu mẫu mượn phòng trên màn hình 390 × 844](04-mobile.png)

## Kiểm thử

Build Vite và 7 kiểm thử đơn vị frontend đạt. Playwright kiểm tra bộ chọn thời gian ở chiều rộng 1440 và 390 px. Bài kiểm thử tích hợp đã gửi đơn, lấy liên kết trong bản ghi email của CVHT, xác nhận đơn và kiểm tra PĐT nhận đơn ở trạng thái chờ. Lần chạy ngoài giờ làm việc đã kiểm tra chặn phê duyệt. Thao tác phê duyệt thành công và chốt lịch trong giờ làm việc chưa được chạy lại trên nhánh này.
