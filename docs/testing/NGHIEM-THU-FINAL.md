# Kết quả QA · StudentHub Demo FINAL

Kiểm thử trên hai project Cloud cô lập, PostgreSQL thử, Camunda và email OUTBOX. Website Windows không tham gia kiểm thử. Số lượng trên ảnh thiết bị là số liệu tổng hợp của QA.

| Kiểm thử | Kết quả trên QA |
| --- | --- |
| Nâng cấp database | Flyway áp dụng V21 trên hai database ở V20. Ba hồ sơ minh họa và số ảnh đối chiếu trước/sau khớp. Biên bản bàn giao vẫn giữ snapshot cũ sau các lần kiểm kê liên kết với hồ sơ. |
| Backend, frontend và build | Maven `verify` 52/52, frontend 14/14, Vite production build đạt |
| REST P1 | 20/20 gồm phân quyền, mail, loại yêu cầu, nhiều phiên, xung đột, điều chỉnh và khoảng đệm |
| Camunda P1–P4 | Sáu nhóm luồng thực gồm trả phòng thường, gia hạn, mất an toàn dùng biên bản thay ảnh, sự cố nhỏ, đơn nhiều phiên và trả muộn. Chạy lại với danh mục thiết bị của các phòng QA để xác minh snapshot lúc bàn giao và kiểm kê liên kết P4. |
| Hồ sơ và vai trò | Chromium xác minh sinh viên có bảy bước, ba hồ sơ minh họa và xem ảnh. CVHT phụ trách có hồ sơ trong lịch sử. Chủ nhiệm CLB không thấy các hồ sơ lớp và bị từ chối khi truy cập URL trái quyền. PĐT xem được hồ sơ xét duyệt. Nhân viên mở được biên bản và hồ sơ trả phòng. Có kiểm tra bước dừng khi bị từ chối, xung đột hoặc quá hạn nhận phòng. |
| Tải ảnh | Chromium chọn tệp thực, chọn nhiều, kéo thả, xóa, thay, xem trước, gửi, tải lại, mở ảnh từ phía nhân viên và xác nhận hoàn tất. Đã kiểm tra thiếu ảnh, sai định dạng, vượt dung lượng và tệp giả PNG bị backend từ chối. |
| Thiết bị | Kiểm tra trạng thái và phân quyền API, số lượng và tổng hợp lệ, từ chối ghi theo phiên bản cũ, kiểm kê liên kết sự cố đã xử lý, trả phòng và lịch sử. Chromium kiểm tra sửa danh mục PĐT, lưu kiểm kê, thu gọn/mở rộng thiết bị cho sinh viên. |
| CVHT nhiều lớp | Hai CVHT tổng hợp và ba lớp thuộc nhiều khóa/ngành. Tự điền phân công đúng năm học, gửi yêu cầu, từ chối truy cập/xác nhận ngoài phạm vi, gửi OUTBOX đúng người và phân biệt đơn vị trong lịch sử. |
| Đăng nhập | Chromium 1440 và 390 px xác minh năm vai trò, sai tài khoản/mật khẩu/vai trò, dropdown và icon, dữ liệu ghi nhớ và đăng xuất. Xác minh hạn 30 phút và phiên quá hạn bị loại bỏ. Đã kiểm tra thuộc tính autocomplete. Chưa thử lưu và tự điền mật khẩu trên Chrome/Edge Windows. |
| Hồi quy bộ chọn ngày | DayField giữ một ô hiển thị, lọc ngày gửi đúng ISO và API trả 200. Bộ chọn ngày giờ đăng ký sinh viên đạt bài Playwright 1440 và 390 px ở múi giờ hệ điều hành khác. |

## Ảnh Chromium

**Hồ sơ sinh viên** · [Trước](../images/final/p4b-truoc.webp) · [Sau khi hoàn tất](../images/final/p4b-sau.webp) · [Đang sử dụng](../images/final/p4b-dang-su-dung.webp) · [Tải minh chứng](../images/final/p4b-upload.webp)

**Thiết bị** · [Danh sách phòng thu gọn](../images/final/p4c-thu-gon.webp) · [Danh sách mở rộng](../images/final/p4c-mo-rong.webp) · [Quản lý PĐT](../images/final/p4c-pdt.webp) · [Kiểm kê nhân viên](../images/final/p4c-nhan-vien.webp) · [Bàn giao và đối chiếu trả phòng](../images/final/p4b-ban-giao-tra-phong.webp)

**Đăng nhập** · [Popup trước](../images/final/popup-truoc.webp) · [Popup sau](../images/final/popup-sau.webp) · [Dropdown đang mở](../images/final/suggestions.webp)

Đọc [hướng dẫn cập nhật Windows](P3A-QA-WINDOWS.md) để sao lưu, cập nhật nhanh nhánh bàn giao, build hai dịch vụ ứng dụng và xác minh Flyway V1–V21.
