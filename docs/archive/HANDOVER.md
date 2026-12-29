# StudentHub Demo · Bàn giao cho tài khoản Codex mới

Cập nhật ngày 03/12/2026, giờ Việt Nam. Đồ án mô phỏng mượn phòng của Trường Đại học Công nghệ. Dùng tài khoản demo nội bộ, giữ dấu nhận diện StudentHub Demo và cấu hình repository Private.

## FINAL P2/P3/P4 · Flyway V28

Bàn giao dùng ba điều kiện bắt buộc và ghi chú tùy chọn. Hạn nhận phòng là mốc sớm hơn giữa 30 phút sau giờ bắt đầu và giờ kết thúc lượt. Danh sách công việc chuyển lượt qua P2, P3 rồi P4 theo giai đoạn thực tế. Từ giờ kết thúc hiện hành đến trước 15 phút sau, sinh viên còn gửi được ảnh và được ghi nhận **Trả muộn**. Tại hạn cuối, ca chưa gửi ảnh kết thúc với kết quả **Không gửi minh chứng** và được tra cứu ở P4. Xem [quy tắc chi tiết và cập nhật Windows](../business-process/P234-DEADLINES-WINDOWS.md).

## FINAL P1 DYNAMIC SLA · Flyway V27

Đăng ký vẫn trước tối thiểu 48 giờ. Backend cảnh báo hoặc chặn theo khả năng giữ đủ 30 phút làm việc cho PĐT. Hạn xác nhận lấy mốc sớm hơn giữa 24 giờ sau khi gửi email đầu thành công và hạn an toàn. Xét duyệt tối đa 10 giờ làm việc và dừng ở cơ hội cuối trước lượt đầu. Nhắc 3h/6h/9h, nhãn GẤP và thông báo website khi còn tối đa 3 giờ làm việc. Chủ nhật, ngày nghỉ, quyết định đã ghi hợp lệ và FIFO được xử lý theo quy tắc hiện hành. [Cập nhật Windows và tài liệu nghiệp vụ cần đồng bộ](../business-process/FINAL-P1-DYNAMIC-SLA-WINDOWS.md)

## FINAL CLUB NAME DISPLAY

Frontend hiển thị tên CLB viết hoa có dấu trong bộ chọn, danh sách, chi tiết và hộp thoại xét duyệt/xác nhận. Tìm CLB không phân biệt dấu và hoa thường. Giá trị lưu và mã CLB giữ nguyên. Khi dữ liệu bàn giao/trả phòng chỉ có tên đơn vị, frontend nhận diện tên CLB theo tiền tố `CLB` hoặc `Câu lạc bộ`. Cập nhật Windows chỉ cần build và khởi chạy lại service `frontend`.

## ACCOUNT ACTIVATION · Flyway V26

V26 thu hồi mật khẩu và phiên của tài khoản nguồn bằng cờ đăng nhập riêng. Chủ hệ thống kích hoạt, khóa, kiểm tra trạng thái hoặc đặt lại mật khẩu theo email/MSSV. [Hướng dẫn kích hoạt Windows](../deployment/ACCOUNT-ACTIVATION-WINDOWS.md)

## DIRECTORY CLEANUP · Flyway V25

Đối chiếu ba CSV snapshot v6 trước khi dọn danh mục. Cleanup cần backup và mã kế hoạch đã duyệt. Công cụ giữ riêng các bản ghi ngoài phạm vi còn liên kết hoặc lịch sử. Cấp tài khoản chỉ xét sinh viên/lớp trong phạm vi; giảng viên thiếu email nguồn được thống kê và giữ trong danh mục. [Quy trình Windows](../deployment/DIRECTORY-CLEANUP-WINDOWS.md)

## FINAL ACCOUNT & WORKFLOW · Flyway V25

Công cụ Preview/Apply/Verify cấp tài khoản từ danh mục gốc và giữ định danh giảng viên ổn định qua nhiều phân công. Windows chạy public bằng thông tin đăng nhập ngẫu nhiên mạnh. Quy tắc demo dễ đoán chỉ dùng trên database QA cô lập. SMTP chuyển email mới đến một Gmail đã cấu hình và giữ quyền token theo người xác nhận nghiệp vụ. Sinh viên có thể hủy trước cửa sổ nhận phòng, hoặc hủy các lượt tương lai còn đủ điều kiện. Các lượt đã bắt đầu cùng audit, biên bản và ảnh được giữ nguyên. [Hướng dẫn Windows](FINAL-ACCOUNT-WORKFLOW-WINDOWS.md)

## FINAL UX POLISH · Flyway V24

Sinh viên xem card quá hạn không có người xử lý. Hồ sơ thuộc **Từ chối / quá hạn** có **Điều chỉnh** để điền lại form, kiểm tra thời gian và phòng theo điều kiện hiện hành, rồi tạo đơn độc lập. Các lượt còn hiệu lực của đơn cũ tiếp tục được tính khi kiểm tra phòng. Email mới cho kết quả không thành công dùng một câu hướng dẫn chung và nêu đúng cấp quyết định. Chi tiết bàn giao, sử dụng và trả phòng của PĐT, nhân viên hiển thị từng phiên, snapshot thiết bị, gia hạn, sự cố và ảnh hiện có. [Sao lưu, cập nhật Windows và ảnh nghiệm thu](FINAL-UX-POLISH-WINDOWS.md)

## FINAL UI CLEANUP · Flyway V24

Nhãn xác nhận phân biệt đồng ý và từ chối. Theo dõi bàn giao tách nút hủy sang cột thao tác và dùng điều kiện từ backend. Thiết bị lọc theo lịch sử kiểm kê thực tế. Sinh viên xem trạng thái theo quyết định hoặc kết quả từng lượt, cùng card lý do riêng ngay dưới tiến trình. [Cập nhật Windows và nghiệm thu](FINAL-UI-CLEANUP-WINDOWS.md)

## FINAL REFINEMENT · Flyway V24

Liên kết xác nhận giữ đích khi đổi sang đúng tài khoản. Sinh viên và người xác nhận giữ phiên 30 phút. Phiên PĐT và nhân viên gia hạn theo hoạt động. PĐT hủy từng lượt chưa bàn giao, ghi cập nhật quản lý thiết bị và khóa phòng bằng trạng thái phòng dùng chung. Ba hồ sơ mẫu có công cụ cập nhật tại chỗ, giữ ID và snapshot. [Cập nhật Windows, hồ sơ mẫu và nghiệm thu](FINAL-REFINEMENT-WINDOWS.md)

## FINAL POLISH · Flyway V23

Các popup đăng nhập tự nhận diện vai trò từ tài khoản. Danh mục thiết bị hỗ trợ khởi tạo 105 địa điểm từ cấu hình theo loại phòng, giữ lịch sử và kiểm kê thực tế. Nhân viên có bảng tra cứu hồ sơ đã trả, đầy đủ biên bản, lịch sử sử dụng và ảnh minh chứng. Bộ lọc P3 tra được theo ngày, phòng và trạng thái của phiên. [Cập nhật Windows và nghiệm thu](FINAL-POLISH-WINDOWS.md)

## FINAL RELEASE · Flyway V23

P1–P4 đã hoàn tất. PĐT có dashboard thiết bị theo tình trạng và phạm vi, nhân viên tiếp tục ghi kiểm kê thực tế. Tập thể lớp và CLB dùng 83 phòng thường. Nhóm/Lab có giảng viên phụ trách được phân công có thể mượn trong toàn bộ 105 địa điểm, theo lịch, sức chứa và trạng thái. Xác nhận dùng luồng cấp 1 hiện có. Các bí danh phòng cùng tài nguyên được đối chiếu khi tính khả dụng và đổi phòng. Demo Mode chốt được phiên liền nhau qua nửa đêm trong cùng đơn, giữ đệm 15 phút với đơn khác.

Dùng hướng dẫn release để sao lưu, cập nhật Windows, bật tùy chọn Demo, kiểm tra dữ liệu và trình diễn. Chỉ chạy đồng bộ snapshot K67–K70 thật ở Windows sau khi duyệt Preview. Các mục bên dưới ghi lại mốc bàn giao trước đó. [Hướng dẫn FINAL RELEASE Windows](FINAL-RELEASE-WINDOWS.md)

## FINAL bổ sung lần 2 · Card sinh viên và thiết bị minh họa

Card thông tin đăng ký và card P2–P4 sinh viên dùng chung `RequestInfoCard`. Danh sách chọn phòng ẩn ghi chú nội bộ, hiển thị tên thiết bị trong một đoạn và tiếp tục gửi đơn qua nút hiện hành. Flyway V22 thêm metadata phân biệt danh mục minh họa và kiểm kê. Dùng Preview/Apply/Verify cho các phòng đủ quyền mượn trên Windows. [Kết quả QA, ảnh và lệnh Windows](FINAL-BO-SUNG-2.md)

## FINAL bổ sung · Xét duyệt, CLB Demo và email

PĐT xem tóm tắt ở cả hai popup, kiểm tra khả dụng khi đọc hồ sơ và gửi quyết định. Từ chối do trùng lịch dùng lý do được backend xác minh lại. Kết quả `CONFLICT` hiển thị là chưa chốt được lịch. Thư mới theo mẫu Phòng Đào tạo và giữ chính sách gửi cũ. Dùng Preview/Apply/Verify để chuẩn hóa CLB Demo trên Windows. Phiên bản Flyway vẫn là V21. [Hướng dẫn Windows và hợp đồng API](FINAL-BO-SUNG.md)

## Cập nhật FINAL ngày 01/12/2026

- P4B · Sinh viên có tiến trình bảy bước và trạng thái theo lượt sử dụng, thẻ thông tin nhận phòng và kết quả trả phòng. Form trả phòng nhận tệp PNG/JPEG từ máy tính, hỗ trợ chọn nhiều ảnh, kéo thả, xem trước, xóa và ghi chú. Ảnh lưu qua API hiện hành và người có quyền mở lại trong popup. CVHT và chủ nhiệm CLB dùng hồ sơ xác nhận cấp 1. PĐT và nhân viên giữ các khu vực nghiệp vụ theo vai trò.
- P4C · Flyway V21 thêm tám nhóm thiết bị, danh mục theo phòng và lịch sử kiểm kê. PĐT nhập số lượng chuẩn. Nhân viên ghi kết quả thực địa. Danh mục chỉ hiện được xác minh khi có dữ liệu tương ứng. Snapshot thiết bị P2 và khi đổi phòng được lưu cùng biên bản hiện hành. Kiểm kê liên kết được với hồ sơ P3/P4. [Schema và API thiết bị](../business-process/THIET-BI-PHONG.md)
- P4D · Chọn vai trò rồi nhập email và mật khẩu. Backend đối chiếu vai trò trước khi cấp phiên 30 phút. Gợi ý trong popup chỉ lưu email, tên, vai trò và thời điểm đăng nhập thành công. Chrome/Edge quyết định việc lưu và tự điền mật khẩu qua các trường autocomplete chuẩn. API xác thực tiếp tục hỗ trợ các client hiện có gửi email và mật khẩu. [Tài khoản demo](../deployment/TAI-KHOAN-DEMO.md)
- P4A · Bộ lọc ngày dùng chung tiếp tục hiển thị một ô `dd/mm/yyyy` và nút lịch bên phải. Giữ nguyên bộ chọn ngày giờ đăng ký của sinh viên.
- Nghiệm thu · [Kết quả kiểm thử và ảnh Chromium](../testing/NGHIEM-THU-FINAL.md).
- Windows · Chạy các khối [sao lưu, cập nhật nhánh và build](../testing/P3A-QA-WINDOWS.md). Dữ liệu học vụ, lịch, phòng, hồ sơ minh họa và cấu hình MailPolicy/Camunda dùng lại trạng thái hiện hành. V21 khởi tạo loại thiết bị. Số lượng từng phòng được nhập qua giao diện theo quyền.

## Cập nhật P4 và chuẩn bị thuyết trình

P4 hoàn tất theo phiên sau kiểm tra thực tế và xác nhận của nhân viên. Hệ thống lưu trạng thái toàn đơn, biên bản, ảnh và xử lý bất thường. Flyway hiện ở V20. [Nghiệp vụ và ánh xạ BPMN](../business-process/P4-TRA-PHONG.md)

Website chính giữ thời gian thực và email hiện hành. Dùng [hướng dẫn cập nhật Windows](../testing/P3A-QA-WINDOWS.md) để sao lưu, cập nhật nhánh, build và xác minh V20. [Demo Mode](../deployment/DEMO-MODE.md) chạy độc lập trên cổng 15303 với OUTBOX. [Công cụ chuẩn bị lịch sử minh họa](../testing/DU-LIEU-MINH-HOA-P4.md) có Preview, Apply và Verify. Ba hồ sơ mẫu có nhãn riêng với kết quả workflow thật. Công cụ mới được áp dụng trên Cloud QA.

## Cập nhật P3A

Trong giao diện sinh viên, chi tiết từng yêu cầu đã phê duyệt chứa bàn giao, biên bản, phiên sử dụng, gia hạn, sự cố và trạng thái chờ trả phòng. Các đường dẫn bàn giao cũ của sinh viên trở về chi tiết yêu cầu. CVHT và chủ nhiệm CLB dùng Thủ tục hành chính để xác nhận. PĐT và nhân viên dùng các tab trong Quản lý mượn phòng. Tra lịch mặc định theo ngày cho tất cả phòng. Xung đột thời khóa biểu có tab riêng.

Hướng dẫn [cập nhật Windows và chạy QA P3A](../testing/P3A-QA-WINDOWS.md) có các lệnh PowerShell cho website chính và project QA riêng. Mốc P3A trước P4 dùng Flyway V19. Quyết định đồng ý hoặc từ chối phòng thay thế do nhân viên ghi nhận sau khi người mượn phản hồi. Chi tiết bước kiểm tra và xác nhận nằm trong phần cập nhật P4.

## Cập nhật P3

P3 đã bổ sung sử dụng theo phiên, gia hạn, xử lý sự cố và tiếp nhận dữ liệu chờ kiểm tra trả phòng. Bản triển khai gồm Flyway V17–V19 và process riêng `studenthub-room-use` trên Camunda. P4 kiểm tra thực tế, xác nhận tiếp nhận lại phòng và hoàn tất toàn đơn là công việc tiếp theo. Xem [tài liệu P3](../business-process/P3-SU-DUNG-PHONG.md) để biết phạm vi, ánh xạ BPMN, API, nghiệm thu và hợp đồng P4.

Khi nâng cấp Windows từ P1/P2, làm theo phần 8 để sao lưu, fetch chính nhánh `studenthub-p1-p2-recovered`, cập nhật nhanh và build lại hai image ứng dụng. Sau khi backend báo `UP`, xác minh Flyway **V1–V19**. Giữ database và hai volume hiện tại. Trên phiên đã tiếp nhận trả phòng, ca kế tiếp cần xác nhận kiểm tra và tiếp nhận lại theo P4 trước khi bàn giao.

Các mục 1–11 dưới đây ghi lại mốc bàn giao **P1/P2 sau 02E** và bằng chứng tương ứng.

## 1. Phiên bản để tiếp nhận

Repository `kimanh15/room-booking-system`, nhánh `studenthub-p1-p2-recovered`. Commit ứng dụng đã xác minh trên local và GitHub trước khi cập nhật tài liệu là `58c3c4440b8893f178482116b01c670f1f0e1d74`. Commit tài liệu nằm sau mốc này và chỉ thay đổi `docs/archive/HANDOVER.md`. Tài khoản mới cần quyền đọc repository để clone và quyền ghi để push khi được giao triển khai. Mở checkout đúng nhánh rồi kiểm tra `git status -sb` và `git log -5 --oneline`. Các tài liệu cũ có ví dụ nhánh `feat/studenthub-real-data`, dùng nhánh bàn giao ở trên cho phiên bản hiện tại.

| Commit | Nội dung và điểm đọc mã |
| --- | --- |
| `42052a4` | P2. `HandoverController`, `HandoverService`, `P2Workflow`, `studenthub-p2.bpmn`, Flyway V15 và `HandoverPage.jsx`. Bộ nghiệm thu `p2_workflow.py`, `p2_browser.cjs`. |
| `27051f4` | 02A. `BookingService`, `P1Workflow`, `OutboxWorker` và `MailPolicy` bảo vệ quyết định cấp 1 và email. `GET /api/requests/{id}` nhận header tùy chọn `X-Confirmation-Token` để kiểm tra hiệu lực cho người xác nhận đúng quyền. `RequestDetail.jsx` hiển thị kết quả khi mở lại liên kết cũ. `confirmation_delivery.py` và `CurrentConfirmationDeadlineTest.java` kiểm tra timer, restart và SMTP. SQL chẩn đoán tại `tools/demo/sql/check_confirmation_history.sql`. |
| `5e502eb` | 02B. `RoleDashboard.jsx`, `WorkspaceNotifications.jsx`, `Shell.jsx`, `Requests.jsx`, `roleWorkspace.js` và `Workspace.css` tách bốn vai trò nghiệp vụ khỏi giao diện sinh viên. API yêu cầu bổ sung `levelOneApproved`, `levelTwoDecided`. API thông báo bổ sung `handover` để điều hướng sang P2. `ui_role_workspaces.cjs` kiểm thử năm vai trò và đối chiếu ảnh sinh viên. |
| `0093041` | 02C. `RequestDetail.jsx/CSS` ẩn card và mã Camunda, lọc lịch sử theo mốc nghiệp vụ, chỉ sinh viên thấy tiến trình. Các chỉnh sửa nhỏ ở bàn giao, thông báo, đăng nhập và phản hồi gửi đơn cải thiện chữ phụ hoặc nội dung. Dữ liệu audit/workflow vẫn lưu. `ui_readability.cjs` kiểm tra năm vai trò trên desktop/mobile và ảnh so sánh. |
| `a3a5707` | 02D. `UI.jsx`, `Workspace.css`, `RequestDetail.jsx/CSS` và `HandoverPage.css` đồng bộ typography, chỉ sinh viên thấy banner theo dõi xét duyệt. `BookingService`, `MailPolicy` và `OutboxWorker` chỉ gửi email tiến độ/kết quả cho sinh viên, kể cả khi xử lý outbox đã tồn tại. Kiểm tra bằng `MailPolicyTest.java`, `confirmation_delivery.py`, `api_p1.py` và browser P1/đọc hiểu. |
| `58c3c44` | 02E. `RequestDetail.jsx` bỏ card Lịch sử xử lý, giữ tiến trình sinh viên và thêm popup xác nhận đủ các phiên. `Requests.jsx`, `RoleDashboard.jsx`, `roleWorkspace.js` phân loại theo cấp 1 hoặc xét duyệt PĐT, `TimetableConflicts.jsx` tinh gọn ghi chú. `BookingService.review` chặn tại hạn qua `POST /api/requests/{id}/review`. GET danh sách và chi tiết phản ánh `REVIEW_EXPIRED`. `V16__review_expiry.sql`, `pdt-sla.bpmn` và `P1Workflow` hỗ trợ kết thúc đơn quá hạn. Test chính gồm `ReviewDeadlineTest.java`, `roleWorkspace.test.js`, `pdt_sla_live.py`, `ui_p1.cjs` và `ui_readability.cjs`. |

## 2. Mục tiêu, tiến độ và phạm vi

Đồ án mô phỏng quy trình mượn phòng học/hội trường trên giao diện mang phong cách StudentHub. Frontend có dấu nhận diện **StudentHub Demo**. Không kết nối đăng nhập Google/VNU thật.

| Phạm vi | Tình trạng trong snapshot |
| --- | --- |
| P1 — tra cứu phòng, gửi/sửa/hủy yêu cầu, CVHT/Chủ nhiệm CLB xác nhận, PĐT xét duyệt, chốt lịch, thông báo | Đã triển khai trên frontend, Spring Boot, PostgreSQL và Camunda; có unit, API, browser và CI tests. |
| P1 — một ngày, nhiều ngày liên tiếp, khung giờ lặp mỗi ngày | Đã triển khai bằng `SINGLE_DAY`, `CONSECUTIVE_DAYS`, `DAILY_WINDOW`; availability và chốt lịch kiểm tra toàn bộ các buổi. |
| Danh mục phòng/TKB và dữ liệu học vụ | Có công cụ import/sync idempotent. Windows đã có dữ liệu vận hành. Cloud dùng dữ liệu tổng hợp riêng. |
| P2 — nhận/bàn giao phòng và thiết bị | Đã triển khai luồng kiểm tra, biên bản, sự cố, sửa/đổi phòng, xác nhận người mượn, quá hạn và truy cập theo ngày. |
| P3 — quản lý lúc đang sử dụng/gia hạn/sự cố trong thời gian sử dụng | Chưa triển khai. Có điểm nối từ P2. |
| P4 — trả phòng và kết thúc toàn bộ đơn | Chưa triển khai. |

Các màn hình StudentHub ngoài luồng mượn phòng là minh họa giao diện; không nên coi các mục menu đó là nghiệp vụ backend đã hoạt động.

### Quy tắc P1 quan trọng

- Thời gian nghiệp vụ: `Asia/Ho_Chi_Minh`.
- Gửi mới/sửa phải trước giờ sử dụng tối thiểu 48 giờ. Không áp dụng lại điều kiện 48 giờ lúc CVHT/PĐT xử lý đơn hợp lệ đã gửi.
- Thời gian sử dụng 07:00–19:00, thứ Hai–thứ Bảy; không cho lịch qua đêm. Khoảng ngày nhiều buổi không được chứa Chủ nhật.
- Khoảng đệm giữa lượt sử dụng cùng phòng: 15 phút; sức chứa, trạng thái/phạm vi được mượn, lịch học có sẵn và booking đã chốt vẫn phải hợp lệ.
- TKB chưa bao phủ một khoảng thời gian không đồng nghĩa ngày đó bị cấm. API phân biệt `timetableCovered` với `available`; mọi bản ghi lịch học đã nhập vẫn được kiểm tra.
- CVHT/Chủ nhiệm CLB có thể phản hồi 24/7 bằng liên kết còn hạn đúng tài khoản được phân công. Mỗi phiên bản đơn chỉ nhận một quyết định cấp 1. Liên kết có tối đa 8 giờ. Hạn xác nhận là mốc sớm hơn giữa 24 giờ từ lần gửi đầu thành công và hạn giữ tối thiểu 30 phút làm việc cho PĐT. Nhắc và cấp liên kết ở giờ 8 và 16 khi còn hiệu lực. Hệ thống ngừng nhắc ngay khi quyết định được lưu.
- PĐT chỉ quyết định trước giờ sử dụng, trong khoảng `[07:00,17:00)` thứ Hai–thứ Bảy, trừ ngày nghỉ cấu hình. Nhắc sau 3, 6 và 9 giờ làm việc khi đơn còn hiệu lực. Hạn là mốc sớm hơn giữa 10 giờ làm việc và kết thúc cơ hội xét duyệt cuối trước lượt đầu. Đến hạn, đơn chưa có quyết định cấp 2 chuyển sang `REVIEW_EXPIRED` và rời hàng đợi. API kiểm tra hạn dưới khóa giao dịch kể cả khi timer chưa chạy. Đối soát sau gián đoạn xử lý cả đơn cũ và bảo toàn quyết định đã lưu trước hạn. Quá hạn không tạo lịch mới hoặc P2, giữ quyết định cấp 1 và lịch hợp lệ của đơn gốc nếu đây là đơn điều chỉnh.
- Chỉ sinh viên thấy tiến trình và banner theo dõi xét duyệt. CVHT/CLB thấy kết quả xác nhận cấp 1 thực tế và có lịch sử xác nhận riêng. Đơn cấp 1 bị từ chối/hết hạn vẫn lưu đúng trạng thái. Popup đọc dữ liệu đơn cùng mọi phiên trước khi gửi quyết định. Giao diện đã bỏ mã Camunda, card Lịch sử xử lý và ghi chú kỹ thuật/múi giờ. Backend giữ audit log.
- Phiên đăng nhập tối đa 30 phút; thời hạn lưu ở backend và frontend tiếp tục đếm sau tải lại.
- Chốt lịch kiểm tra lại xung đột trong transaction. Đơn chờ không giữ phòng. Xung đột TKB phát sinh sau khi booking đã chốt được ghi nhận để xử lý, không âm thầm xóa lịch booking.

Những cập nhật 02A–02E là quy tắc đã chốt cho P1/P2. Khi đối chiếu TO-BE cũ, dùng các quy tắc thời gian ở trên, chính sách email theo vai trò ở mục 7 và trạng thái hết hạn 02E thay cho hành vi cũ chỉ cảnh báo rồi giữ đơn chờ xét duyệt. Chi tiết, thứ tự ưu tiên khi tài liệu mâu thuẫn, và ngoại lệ: [`docs/business-process/P1-NGHIEP-VU.md`](../business-process/P1-NGHIEP-VU.md), [`docs/archive/THOI-GIAN-P1.md`](THOI-GIAN-P1.md), [`docs/studenthub-ui/BO-CHON-NGAY-GIO.md`](../studenthub-ui/BO-CHON-NGAY-GIO.md).

### P2 — nhận và bàn giao

P2 tạo lượt bàn giao gắn với phiên đã được P1 chốt. Nhân viên xem hàng đợi, kiểm tra người nhận/ca trước/phòng/thiết bị, ghi biên bản; có thể ghi sự cố, xử lý, đề xuất phòng thay thế và chỉ chốt đổi phòng sau khi kiểm tra lịch lại. Từ chối đổi phòng/hết hạn ghi nhận kết quả và thông báo mà không biến quyết định P1 đã duyệt thành từ chối. Với lịch nhiều ngày, lượt bàn giao và xác nhận mở/đóng được gắn theo ngày sử dụng thích hợp.

Trạng thái, cửa sổ bàn giao, bảng dữ liệu, API và hướng dẫn nghiệm thu P2: [`docs/business-process/P2-BAN-GIAO.md`](../business-process/P2-BAN-GIAO.md). P2 dừng trước quản lý đầy đủ lúc sử dụng, gia hạn và trả phòng.

## 3. Kiến trúc và công nghệ

```mermaid
flowchart LR
  Browser[React 19 + Vite] -->|REST JSON / Bearer token| API[Spring Boot 4]
  API --> PG[("PostgreSQL 17 + Flyway V1–V16")]
  API -->|Camunda Java client| Zeebe[Camunda / Zeebe 8.8]
  Zeebe --> Workers[Workers P1, P2, PĐT SLA]
  Workers --> PG
  API --> Outbox[Email outbox]
  Outbox --> SMTP[SMTP tùy chọn; mặc định outbox demo]
```

- Frontend: React 19, Vite 6, React Router, Lucide; Nginx trong image Compose. Gọi backend qua `/api`.
- Backend: Java 25, Spring Boot 4.0.0, Spring Security stateless, BCrypt, JDBC, REST JSON, Flyway.
- Database: PostgreSQL 17; migration là nguồn cấu trúc chuẩn. Không dùng SQLite/in-memory cho phiên hoạt động.
- Workflow: Camunda/Zeebe 8.8.46 standalone trong Compose. Backend workers thực hiện side effects và lưu thay đổi nghiệp vụ trong PostgreSQL.
- Email: outbox bền vững trong PostgreSQL. SMTP chỉ bật khi chủ dự án cấu hình riêng và allowlist người nhận.
- Compose khởi chạy `frontend`, `backend`, `postgres`, `camunda`; cổng phát triển được bind localhost.

### Cấu trúc thư mục chính

| Thư mục/tệp | Nội dung |
| --- | --- |
| `frontend/src/pages/` | Đăng nhập, Tổng quan, tạo/theo dõi yêu cầu, lịch nhân viên, bàn giao P2. |
| `frontend/src/components/` | Shell/sidebar/header, biểu mẫu, chọn ngày giờ/phòng, dashboard và component dùng chung. |
| `frontend/src/lib/` | REST client, quy tắc chọn ngày/giờ và lập các phiên sử dụng. |
| `backend/src/main/java/vn/edu/uet/booking/` | API, bảo mật, nghiệp vụ booking, đại diện, directory, mail/outbox, bàn giao và Camunda workers. |
| `backend/src/main/resources/db/migration/` | Flyway migrations V1–V16. |
| `backend/src/main/resources/bpmn/` | BPMN P1, P2 và SLA PĐT được triển khai lên Zeebe. |
| `backend/src/test/` | Unit/integration tests backend. |
| `tests/` | REST/browser/Playwright, kiểm thử luồng P1/P2, import, timer và fixture tổng hợp. |
| `tools/` | Công cụ import/sync danh mục học vụ và script thiết lập demo. Không chứa file dữ liệu nguồn. |
| `docs/` | Tài liệu nghiệp vụ, thời gian, import, Camunda, SMTP, UI và P2. Ảnh UI tham chiếu đã được lưu ở `docs/studenthub-ui/`. |
| `compose.yaml`, `.env.example` | Hạ tầng phát triển cục bộ và tên biến cấu hình mẫu. `.env` thật bị ignore. |

## 4. Database, migration và dữ liệu

Compose lưu PostgreSQL tại volume `postgres_data`, Camunda tại `camunda_data`. Flyway hiện có V1–V16; V15 bổ sung nhận/bàn giao và ràng buộc occupancy. Một số nhóm bảng quan trọng: `users`, `auth_sessions`, `organizations`, `organization_members`, `rooms`, `booking_requests`, `booking_sessions`, `booking_approvals`, `room_calendar`, `confirmation_tokens`, `email_outbox`, `booking_audit`, `notifications`, `academic_*`, `timetable_conflicts`, `booking_handovers`, `handover_records`, `handover_events`, `handover_incidents`, `handover_authorizations`, `handover_prior_checks`, `handover_daily_access`. Migration V15 tạo view `handover_slots`. V16 thêm `REVIEW_EXPIRED` vào ràng buộc trạng thái và tạo chỉ mục hạn xét duyệt cho đơn đang chờ. V4 lưu `review_started_at`, `pdt_remind_at`, `pdt_overdue_at` theo lịch làm việc và `business_holidays`. Đối soát dùng mốc đã lưu, giữ audit `PDT_OVERDUE` cũ và chỉ kết thúc đơn đủ hạn chưa có quyết định cấp 2. Các bảng `workflow_commands`, `workflow_job_effects` và `pdt_sla_dispatch` hỗ trợ xử lý bền vững và retry.

Migrations chạy tăng dần khi backend khởi động. Không sửa migration cũ đã chạy trên DB dùng chung; bổ sung migration kế tiếp nếu có thay đổi schema được duyệt. Luôn dùng cùng Compose project/volume khi cập nhật. Trước khi chạy bản mới trên dữ liệu thật/demo đã nhập, tạo và kiểm tra backup PostgreSQL. Chỉ chạy `docker compose down` khi cần dừng; tuyệt đối tránh `docker compose down -v` nếu muốn giữ dữ liệu.

Danh mục phòng, thời khóa biểu, dữ liệu sinh viên/giảng viên/lớp/CLB và hồ sơ nhập học vụ **không được commit**. `.gitignore` loại CSV/XLSX/export/backup và `.data/`; phải dùng tệp đã được cung cấp qua kênh riêng và làm theo [`docs/database/NHAP-DU-LIEU.md`](../database/NHAP-DU-LIEU.md), [`docs/database/NHAP-DANH-MUC-HOC-VU.md`](../database/NHAP-DANH-MUC-HOC-VU.md). File phòng chuẩn là `studenthub_rooms_final.csv`, thay thế bản `studenthub_rooms_updated.csv` cũ. Không import lại tùy tiện lên database đã có dữ liệu và không chạy fixture kiểm thử trên database người dùng.

## 5. Camunda/BPMN

| BPMN process key | Vai trò |
| --- | --- |
| `studenthub-room-booking-p1` (`studenthub-p1.bpmn`) | `P1Workflow` khởi tạo P1, nhắc/xử lý quá hạn xác nhận, chuyển hàng đợi, xét duyệt và chốt lịch. |
| `studenthub-pdt-working-sla` (`pdt-sla.bpmn`) | `PdtSlaWorkflow` dùng timer tuyệt đối cho mốc 3h/6h/9h, GẤP và hết hạn do backend tính. `BookingService.reconcileReviewExpiry` đối soát kể cả khi Zeebe gián đoạn. |
| `studenthub-room-handover` (`studenthub-p2.bpmn`) | `P2Workflow` điều phối nhận/bàn giao, quá hạn và bắt đầu sử dụng. Process P2 tách khỏi P1. |

Zeebe lưu workflow state trong `camunda_data`; PostgreSQL giữ trạng thái nghiệp vụ/outbox bền vững. Giữ nguyên cả hai volume khi backend/Camunda restart. Mô hình worker và tình huống retry: [`docs/architecture/CAMUNDA.md`](../architecture/CAMUNDA.md).

## 6. API hiện có (tóm tắt)

Đây là REST JSON dưới `/api`; request nghiệp vụ cần Bearer session token. Các controller và mã nguồn hiện hành là hợp đồng chính, không đổi payload/response khi chưa có quyết định tương thích API.

| Nhóm | Endpoint chính |
| --- | --- |
| Đăng nhập/phiên | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `GET /api/time-policy` |
| Đơn P1 | `GET /api/organizations`, `GET /api/rooms`, `GET /api/requests`, `GET /api/requests/{id}`, `POST /api/requests`, `PATCH /api/requests/{id}`, `POST /api/requests/{id}/confirm`, `/review`, `/cancel` |
| Lịch/thông báo | `GET /api/calendar`, `/api/rooms/{roomId}/weekly-timetable`, `/api/notifications`, `POST /api/notifications/{id}/read`, `/api/timetable-conflicts`, `POST /api/timetable-conflicts/{id}/resolve`, `POST /api/timetable-sync` |
| Outbox | `GET /api/outbox`, `POST /api/outbox/{id}/retry`, `POST /api/outbox/{id}/simulate-failure` |
| Danh mục học vụ/đại diện | `/api/academic/faculties`, `/faculties/{code}/majors`, `/classes`, `/classes/{code}`, `/classes/{code}/advisor`, `/students/me`, `/students/{code}`, `/clubs`, `/teachers` |
| P2 bàn giao | `GET /api/handovers`, `/handovers/{id}`, `/handovers/{id}/replacement-rooms`, `POST /api/handovers/{id}/actions` |

`GET /api/requests/{id}` hỗ trợ `X-Confirmation-Token` khi kiểm tra liên kết xác nhận. Danh sách/chi tiết dùng `levelOneApproved`, `levelTwoDecided`, `decisionPending` và `status` để hiển thị theo vai trò. `POST /api/requests/{id}/review` trả HTTP 409 khi đơn hết hạn. Vai trò hiện có gồm `STUDENT`, `ADVISOR`, `CLUB_MANAGER`, `PDT`, `LECTURE_STAFF`. Backend kiểm tra quyền trên mọi thao tác; ẩn nút frontend không thay thế phân quyền server.

## 7. Dữ liệu, tài khoản và email vận hành

Windows giữ database chính đã nhập danh mục phòng, thời khóa biểu và danh mục học vụ (sinh viên, giảng viên, lớp, cố vấn, CLB). Cloud chỉ dùng fixture tổng hợp và SMTP sink hoặc outbox. Chưa đối chiếu trực tiếp số lượng bản ghi hoặc cấu hình trên máy Windows. Đọc `docs/database/NHAP-DU-LIEU.md` và `docs/database/NHAP-DANH-MUC-HOC-VU.md` để kiểm tra metadata và dữ liệu bằng truy vấn chỉ đọc. Công cụ nằm tại `tools/academic_import`, `tools/academic_directory` và `tools/demo`. Giữ nguyên hai volume và dùng nguồn gốc lưu riêng nếu có tác vụ nhập dữ liệu mới. TKB demo sinh 16 tuần từ 07/09/2026, công bố độ phủ 15 tuần đến hết 20/12/2026. Lịch đã nhập ngoài vùng phủ vẫn được kiểm tra.

Ba hình thức mượn dùng `SINGLE_DAY`, `CONSECUTIVE_DAYS` và `DAILY_WINDOW`. Hình thức liên tục dùng mốc bắt đầu ngày đầu và mốc kết thúc ngày cuối, các ngày giữa dùng khung hoạt động. Hình thức khung giờ cố định lặp cùng khung giờ mỗi ngày. Danh sách phiên được xác minh lại và ghi lịch nguyên khối. Sinh viên chọn đại diện lớp, CLB hoặc nhóm khác, có kiểm tra hồ sơ và người xác nhận đúng thẩm quyền. Đơn điều chỉnh có quyết định riêng. Lịch đã duyệt được giữ đến khi điều chỉnh thành công. PĐT xét duyệt theo thời điểm đăng ký, sau đó thời điểm xác nhận cấp 1 và mã đơn. Tra cứu `GET /api/rooms?recommend=true` lọc theo tất cả phiên, gợi ý toàn bộ phòng hợp lệ có sức chứa nhỏ nhất, rồi xếp trong từng nhóm theo tầng, tòa và mã phòng. Phòng chưa có số tầng xếp sau trong nhóm. Đổi tiêu chí yêu cầu tra cứu lại. [Quy tắc đề xuất phòng](../business-process/DE-XUAT-PHONG.md) · [Đối tượng đại diện](../business-process/DOI-TUONG-DAI-DIEN.md)

| Vai trò demo | Định danh đăng nhập mẫu | Phạm vi |
| --- | --- | --- |
| `STUDENT` | `demo@vnu.edu.vn` | Tạo, điều chỉnh, hủy hợp lệ, theo dõi đơn và lượt bàn giao của mình. |
| `ADVISOR` | `cvht.demo@vnu.edu.vn` | Xác nhận hoặc từ chối đơn được phân công. |
| `CLUB_MANAGER` | `clb.demo@vnu.edu.vn` | Xác nhận hoặc từ chối đơn CLB được phân công. |
| `PDT` | `pdt.demo@vnu.edu.vn` | Duyệt cấp 2, lịch phòng, phối hợp xung đột và theo dõi bàn giao. |
| `LECTURE_STAFF` | `staff.demo@example.invalid` | Tra lịch, kiểm tra điều kiện nhận phòng và xử lý bàn giao. |

Cấu hình đăng nhập và dữ liệu đại diện demo xem tại [Tài khoản demo](../deployment/TAI-KHOAN-DEMO.md). `MailPolicy` áp dụng khi tạo bản ghi outbox và khi gửi qua SMTP. Sinh viên nhận email tiến độ/kết quả P1/P2, gồm kết quả quá hạn xét duyệt. CVHT/CLB chỉ nhận thư yêu cầu xác nhận và nhắc hợp lệ ở giờ 8/16. PĐT và nhân viên chỉ nhận thông báo hệ thống. Tiêu đề ghi nhãn vai trò và mã đơn dù dùng chung hộp thư Gmail.

Backend ghi quyết định cấp 1 và `workflow_commands` trong cùng giao dịch. Camunda workers kiểm tra quyết định đã ghi trước khi chạy timer, dùng khóa và lưu `workflow_job_effects` để retry an toàn. 02A thu hồi liên kết còn lại, chặn thư nhắc đang chờ và kiểm tra lại ngay trước SMTP. Worker phân biệt `PENDING`, `SENDING`, `SENT`, `FAILED`, `BLOCKED`, `UNCERTAIN` và giữ lịch sử gửi. Khi không rõ SMTP đã chấp nhận hay chưa, worker giữ `UNCERTAIN` để tránh gửi trùng. Gmail SMTP thật trên Windows cần giữ nguyên cấu hình cục bộ và allowlist. SMTP kiểm tra vai trò, địa chỉ nhận hiện tại, hồ sơ và phạm vi đại diện demo, hiệu lực của liên kết xác nhận và `SMTP_ALLOWED_RECIPIENTS`. Gmail dùng cổng 587 với STARTTLS. Lưu thông tin xác thực riêng trên máy chạy demo. Các tùy chọn nằm trong `.env.example`. `BASE_URL` phải mở được từ máy đọc email. Khi dùng QA, ưu tiên `EMAIL_MODE=OUTBOX` hoặc sink riêng với địa chỉ `example.invalid`. [Thiết lập email và xử lý trạng thái](../deployment/EMAIL-SMTP-P1.md)

P2 mở cửa sổ nhận trước giờ bắt đầu 30 phút và cho nhận đến mốc sau giờ bắt đầu 30 phút nếu còn thời gian sử dụng. Nhân viên xác minh người nhận hoặc người được ủy quyền, ca trước, an toàn phòng và thiết bị. Nếu phát sinh sự cố, xử lý hoặc tìm phòng thay thế, ghi quyết định của người mượn và kiểm tra lại lịch trước khi đổi. Quá hạn hoặc không thể bàn giao giải phóng lịch của lượt liên quan. [Quy trình, trạng thái và API P2](../business-process/P2-BAN-GIAO.md)

## 8. Cập nhật Windows và chạy Cloud

### Windows đang có website và database

Dùng PowerShell tại repository hiện có, Docker Desktop chạy Linux containers qua WSL2. Giữ nguyên thư mục, Compose project, volume và cấu hình cục bộ hiện tại. Chạy **nguyên khối thứ nhất** để kiểm tra nhánh và sao lưu. Kết quả mong đợi là thấy container PostgreSQL đúng project và bản dump có trong thư mục cục bộ `.data`. Nếu báo lỗi, dừng trước khi cập nhật và kiểm tra đúng project, dịch vụ PostgreSQL và dung lượng đĩa.

```powershell
git status --short --branch
if ($LASTEXITCODE -ne 0) { throw "Không đọc được trạng thái Git" }
if (git status --porcelain) { throw "Working tree còn thay đổi. Giữ lại trước khi cập nhật" }
docker compose ps
if ($LASTEXITCODE -ne 0) { throw "Compose chưa sẵn sàng" }
$dump = "studenthub-before-update-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
New-Item -ItemType Directory -Force .data | Out-Null
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw "Sao lưu thất bại" }
docker compose exec -T postgres pg_restore --list "/tmp/$dump" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không đọc được danh mục trong bản sao lưu" }
docker compose cp "postgres:/tmp/$dump" ".data/$dump"
if ($LASTEXITCODE -ne 0 -or !(Test-Path ".data/$dump")) { throw "Chưa sao chép được bản sao lưu" }
```

Sau khi xác nhận bản sao, chạy **nguyên khối thứ hai**. Nhánh cục bộ được tạo từ nhánh đã fetch nếu chưa tồn tại. `--ff-only` sẽ dừng nếu lịch sử lệch. Khi build thất bại, giữ dịch vụ hiện tại, kiểm tra lỗi build rồi thử lại. Kiểm tra HEAD khớp nhánh đã fetch và chứa commit ứng dụng 02E. HEAD có thể là commit chỉ cập nhật tài liệu.

```powershell
$branch = 'studenthub-p1-p2-recovered'
git fetch origin $branch
if ($LASTEXITCODE -ne 0) { throw "Fetch thất bại. Kiểm tra quyền GitHub" }
$target = git rev-parse FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw "Không đọc được SHA đã fetch" }
git show-ref --verify --quiet "refs/heads/$branch"
if ($LASTEXITCODE -eq 0) {
    git switch $branch
} else {
    git switch --no-track -c $branch $target
}
if ($LASTEXITCODE -ne 0) { throw "Không chuyển được nhánh" }
git merge --ff-only $target
if ($LASTEXITCODE -ne 0) { throw "Lịch sử nhánh lệch. Dừng để kiểm tra" }
if ((git rev-parse HEAD) -ne $target) { throw "HEAD không khớp nhánh bàn giao đã fetch" }
git merge-base --is-ancestor 58c3c4440b8893f178482116b01c670f1f0e1d74 HEAD
if ($LASTEXITCODE -ne 0) { throw "HEAD chưa chứa bản ứng dụng 02E" }
git log -2 --oneline
docker compose build backend frontend
if ($LASTEXITCODE -ne 0) { throw "Build thất bại" }
docker compose up -d --no-deps backend
if ($LASTEXITCODE -ne 0) { throw "Không khởi động được backend" }
$health = $null
for ($attempt = 0; $attempt -lt 60; $attempt++) {
    try { $health = Invoke-RestMethod http://localhost:8080/actuator/health } catch {}
    if ($health.status -eq 'UP') { break }
    Start-Sleep -Seconds 2
}
if ($health.status -ne 'UP') { throw "Backend chưa UP. Xem docker compose logs --tail 100 backend camunda postgres" }
docker compose up -d --no-deps --force-recreate frontend
if ($LASTEXITCODE -ne 0) { throw "Không khởi động được frontend" }
docker compose ps
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c "SELECT version, success FROM flyway_schema_history ORDER BY installed_rank"
if ($LASTEXITCODE -ne 0) { throw "Không đọc được lịch sử Flyway" }
```

Mong đợi frontend mở tại `http://localhost:5173` và Flyway V1–V19 thành công. Nếu dùng cổng khác, thay URL trên theo `docker compose ps`. Khi frontend trả 502, xác minh backend UP và làm mới container frontend để Nginx phân giải lại backend. Khi lỗi cổng, tra cứu dịch vụ chiếm cổng và cấu hình đúng project. Khi Camunda chưa sẵn sàng, kiểm tra health và log Camunda, giữ volume. Với lỗi Flyway, xem log và kiểm tra phiên bản/checksum, giữ nguyên migration đã áp dụng. V16 tự chạy khi khởi động backend. Sau đó rà hàng đợi PĐT và thông báo quá hạn của sinh viên. Đơn cũ đã đủ hạn và chưa có quyết định cấp 2 sẽ được đối soát. Sao lưu chứa dữ liệu riêng cần lưu cục bộ. Dùng `docker compose stop` nếu cần tạm dừng và giữ volumes.

### Cloud và môi trường thử mới

Nếu chưa có checkout, chạy từng lệnh sau rồi kiểm tra nhánh và lịch sử. Khi GitHub từ chối truy cập, kiểm tra quyền của tài khoản mới đối với repository Private.

```text
git clone --branch studenthub-p1-p2-recovered --single-branch https://github.com/kimanh15/room-booking-system.git
cd room-booking-system
git status -sb
git log -5 --oneline
git merge-base --is-ancestor 58c3c4440b8893f178482116b01c670f1f0e1d74 HEAD
```

Mong đợi working tree sạch và lệnh cuối trả mã 0. Nếu thiếu commit, kiểm tra lại nhánh và quyền truy cập trước khi tiếp tục.

Trên Windows cài Git và Docker Desktop với WSL2 trước bước này. Mở PowerShell hoặc terminal tại checkout riêng. Chạy từng lệnh, dừng nếu lỗi. Với stack QA mới, lấy các biến từ `.env.example` và giữ chế độ outbox. Docker Compose cần project và cổng riêng nếu máy đang có stack khác. Cấu hình thử dùng outbox, dữ liệu tổng hợp và địa chỉ loopback.

```text
docker compose -p studenthub-qa config --quiet
docker compose -p studenthub-qa up -d --build
docker compose -p studenthub-qa ps
```

Đợi backend `UP` và đủ V1–V19 rồi mới nạp fixture của bài kiểm thử vào database QA trống. Với lỗi phân giải Maven Central trong Docker Cloud, cách đã dùng là build ngoài container bằng Java 25/Maven 3.9 và Node 22, sau đó đóng gói JAR và `frontend/dist` vào image runtime. Đặt cổng frontend/backend riêng nếu cổng Cloud bị chiếm. Mở URL loopback từ Chrome trong chính Cloud hoặc dùng preview riêng được cấp. Cloud preview và ảnh từ các lượt trước phụ thuộc vòng đời môi trường.

## 9. Bằng chứng nghiệm thu

| Phiên bản | Đã chạy trên Cloud |
| --- | --- |
| Khôi phục P1/P2 | Maven 46/46, frontend 12/12, REST P1 7/7 ngoài giờ và 20/20 trong giờ, timer P1 5/5, SLA qua restart, browser P1/P2, 5 nhóm workflow P2, đóng/mở theo ngày và đề xuất phòng. Flyway V1–V15 chạy trên QA trống. |
| 02A | Maven 47/47, frontend 12/12 và build production, REST P1 20/20, timer P1 5/5, SLA 3/6 giờ qua restart, workflow P2 5 nhóm, browser P1/P2 và đóng/mở theo ngày. `confirmation_delivery.py` đạt gồm xác nhận đồng thời, khôi phục khi lệnh còn chờ, chặn thư cũ, SMTP sink/allowlist/retry và phân biệt ba vai trò chung hộp thư. Bốn ảnh sinh viên trước/sau khớp. |
| 02B | Maven 47/47, frontend 12/12 và build production, REST P1 20/20, browser P1/P2 và workflow P2 5 nhóm. Năm vai trò trên desktop/mobile, luồng đọc thông báo, tự cập nhật số chưa đọc và kiểm tra một số đường dẫn/API ngoài quyền. 12 cặp ảnh sinh viên trùng khớp khi che đồng hồ phiên. |
| 02C | Frontend 12/12 và build production, Chromium cho cả năm vai trò ở 1440 và 390 px, browser P1/P2, workflow P2 5 nhóm. Sáu cặp ảnh tổng quan, form và danh sách sinh viên khớp khi che đồng hồ phiên. Chỉ frontend và test thay đổi, lượt này không chạy lại SMTP, timer hoặc restart. |
| 02D | Maven 48/48, frontend 12/12, production build đạt, REST P1 20/20, browser P1/P2, 10 lượt kiểm tra năm vai trò trên desktop/mobile và QA SMTP sink đạt. Kiểm tra hai đơn độc lập, timer chưa xác nhận, nhãn ba vai trò trong một hộp thư, chặn thư tiến độ cũ của vai trò tác nghiệp, allowlist và retry. |
| 02E | Maven `verify` 49/49, frontend 14/14, production build đạt, REST P1 20/20, timer xác nhận 5/5. Chromium đạt 10/10 lượt (năm vai trò trên desktop/mobile). Kiểm tra popup ba phiên, luồng bàn giao P2 trên browser, đơn cũ quá hạn, API từ chối ngay tại hạn và quyết định đã lưu trước hạn được xử lý sau khi Camunda phục hồi, email qua outbox và Flyway V1–V16 thành công trên QA. Đồng hồ làm việc/ngày lễ có test Java, kiểm thử SLA thực tế rút ngắn các hạn trên dữ liệu QA. |

**Windows theo báo cáo của chủ dự án.** P1-000001 được xác nhận sau hai email nhắc. P1-000002 được xác nhận ngay sau khi gửi và không có nhắc. Tại lúc kiểm tra, Camunda đã xử lý thành công cả hai quyết định. Dữ liệu của hai đơn không cho thấy thư nhắc được gửi sau lúc xác nhận. 02A vẫn sửa trường hợp thư nhắc chưa gửi còn trong hàng đợi. Chủ dự án phản hồi tạm thời hài lòng với P1/P2 sau 02E. Bằng chứng của 02E ở bảng trên là QA Cloud. Chưa xác minh trực tiếp Gmail thật, dữ liệu Windows hoặc Flyway V16 trên Windows. P3/P4 chưa có nghiệm thu.

### Lệnh và script cần dùng khi kiểm tra lại

- Build tại `backend` bằng `mvn -B verify`. Với frontend chạy `npm --prefix frontend ci`, `npm --prefix frontend test` và `npm --prefix frontend run build`.
- REST P1 dùng `tests/integration/api_p1.py` với `--base-url` và `--report`. Nạp `tests/fixtures/p1_fixture.sql` và `tests/fixtures/representative_fixture.sql` trên QA trống theo `.github/workflows/ci.yml`. `tests/integration/pdt_sla_live.py` dùng `API_BASE_URL` và `QA_COMPOSE` để trỏ vào project QA riêng. Chạy với `--restart-camunda` để kiểm tra nhắc, quá hạn và đối soát. Chạy riêng với `--decision-before-deadline` trong giờ PĐT để kiểm tra quyết định hợp lệ đã ghi trước hạn khi broker gián đoạn. Timer xác nhận dùng `tests/integration/api_p1.py --timers`, `CONFIRMATION_DURATION=PT10S` và đồng hồ thực.
- P2 dùng `tests/integration/p2_workflow.py --compose-file <compose-qa> --base-url <api-qa>` trên stack `studenthub-2d-qa` với dữ liệu phòng thử. Chuẩn bị theo `docs/business-process/P2-BAN-GIAO.md`. Dòng JSON cuối là đối số cho `tests/browser/p2_browser.cjs`. Bài kiểm thử chuẩn cần chạy trong giờ PĐT hoặc dùng bản sao QA với `Clock.offset` theo hướng dẫn P2.
- Browser cần `npm --prefix tests ci` và Chromium qua Playwright. Chạy `tests/browser/ui_p1.cjs`, `tests/browser/booking_picker.cjs`, `tests/browser/session_timeout.cjs`, `tests/browser/room_recommendation_ui.cjs`, `tests/browser/ui_role_workspaces.cjs` và `tests/browser/ui_readability.cjs` ở thư mục gốc với `BASE_URL`. Có thể dùng `BROWSER_PATH` trỏ đến Chromium đã cài. Cấp bản build tham chiếu qua `STUDENT_BASELINE_DIST` cho 02B hoặc `BASELINE_DIST` cho bài đối chiếu 02C–02E. Ảnh QA đi vào `UI_ARTIFACTS` hoặc `test-results`.
- `tests/integration/confirmation_delivery.py` và `tests/integration/smtp_outbox.py` dùng sink cục bộ. Các bài import, sync, rollback và kiểm tra danh mục nằm ở `tests/integration/academic_*.py`, `tests/integration/demo_directory.py`. Xem thêm `tests/integration/booking_sessions_restart.py` và `tests/integration/timetable_coverage.py`.
- Khi cần đối chiếu hai đơn Windows, chạy **một lệnh PowerShell** sau. Mong đợi ba bảng chẩn đoán với mã đơn, quyết định, lệnh workflow, số lượt nhắc và trạng thái gửi. Với lỗi kết nối, xác nhận đúng Compose project và PostgreSQL trước khi chạy lại.

```powershell
Get-Content -Raw -Encoding UTF8 tools/demo/sql/check_confirmation_history.sql | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub
```

## 10. Tài liệu gốc cần chuyển cho Codex mới

Các tài liệu kỹ thuật đã version trong repository, có thể đọc trực tiếp sau khi cấp quyền: `README.md`, `docs/business-process/P1-NGHIEP-VU.md`, `docs/archive/THOI-GIAN-P1.md`, `docs/business-process/P2-BAN-GIAO.md`, `docs/architecture/CAMUNDA.md`, `docs/testing/KIEM-THU.md`, `docs/database/NHAP-DU-LIEU.md`, `docs/database/NHAP-DANH-MUC-HOC-VU.md`, `docs/business-process/DOI-TUONG-DAI-DIEN.md`, `docs/deployment/EMAIL-SMTP-P1.md`, `docs/studenthub-ui/BO-CHON-NGAY-GIO.md`, `docs/business-process/DE-XUAT-PHONG.md`, `docs/studenthub-ui/README.md` cùng ảnh giao diện tham chiếu trong `docs/studenthub-ui/`.

Nếu tài khoản mới không thừa kế cuộc trò chuyện/tệp đính kèm, cung cấp lại qua kênh phù hợp:

1. `Phan_tich_nghiep_vu_TO_BE_CHOT_CUOI_CUNG.docx` — đặc tả nghiệp vụ chốt chính cho P1.
2. `Phan_tich_nghiep_vu_TO_BE_Final.docx` — tài liệu nghiệp vụ nền.
3. `BPMN Quy trình mượn phòng TO-BE (5).bpmn` — BPMN nguồn TO-BE; đối chiếu với ba BPMN executable đang trong repo.
4. `ERD_SCRIPT-SQL_DATA (2).pdf` — ERD tham khảo; script trong tài liệu có cú pháp MySQL, còn implementation hiện dùng PostgreSQL/Flyway.
5. `TKB HKI Cập nhật 20.08.2026.xlsx` và `studenthub_rooms_final.csv` — chỉ chuyển khi tác vụ cần nhập/kiểm tra dữ liệu; CSV cuối thay cho `studenthub_rooms_updated.csv`.
6. Dữ liệu danh mục học vụ (sinh viên, giảng viên, lớp, cố vấn, CLB) chỉ khi cần tiếp tục tác vụ đó, qua kênh truyền được kiểm soát. Đây là dữ liệu cá nhân/nhạy cảm, không tải lên GitHub hoặc gắn vào prompt/tài liệu bàn giao công khai.

Ảnh tham chiếu UI hiện có trong repo; không cần lấy tài nguyên logo/banner gốc ngoài phạm vi quyền sử dụng. Tài khoản mới phải giữ dấu hiệu demo và không thu thập thông tin đăng nhập cổng trường thật.

## 11. Việc tiếp theo và điểm nối P3/P4

1. Tiếp nhận repository trên tài khoản mới, xác minh nhánh và mốc ứng dụng 02E.
2. Triển khai P3 về sử dụng phòng, gia hạn và xử lý sự cố sau khi đọc TO-BE và BPMN nguồn.
3. Triển khai P4 về trả phòng, kiểm tra phòng/thiết bị và hoàn tất sau khi đối chiếu tài liệu nguồn.
4. Bổ sung mô phỏng thời gian phục vụ trình diễn.
5. Tích hợp và nghiệm thu P1–P4 trên Windows.

P2 có hai đường đến cùng điểm nối. Nhận sớm tạo `HANDED_OVER`. Đến giờ sử dụng, Camunda gọi worker `p2.begin-use`, sau đó `HandoverService.started` cập nhật sang `IN_USE`. Nếu nhận trong giờ sử dụng hợp lệ thì `HandoverService` có thể ghi `IN_USE` ngay. `booking_handovers.ended_at` đánh dấu kết quả bàn giao P2. Các lượt `FAILED`, `OVERDUE` và `WITHDRAWN` kết thúc ở P2.

Dùng `booking_requests` và `booking_sessions` để đọc đơn, quyết định P1 và các phiên gốc. `booking_handovers` giữ trạng thái và phòng bàn giao thực tế. `handover_records` giữ thông tin người nhận, thời điểm và kiểm tra phòng/thiết bị. Đọc `handover_slots` cùng `room_calendar` để xác định phiên và lịch chiếm phòng còn hiệu lực. Lịch lặp theo ngày có lượt P2 riêng cho mỗi phiên. Lịch liên tục dùng một lượt P2 và theo dõi đóng/mở theo ngày qua `handover_daily_access`.

Khi thiết kế P3, kiểm tra cả hai đường dẫn vào `IN_USE` và cơ chế retry Camunda trước khi chọn cách triển khai. Đọc tài liệu nguồn để xác định quyền và hạn gia hạn, quy tắc xung đột và sự cố, điều kiện trả phòng, thiết bị và cách kết thúc mỗi phiên/toàn đơn. Mô hình dữ liệu và API P3/P4 sẽ được quyết định từ các yêu cầu đó. Migration tiếp theo bắt đầu từ **V17** nếu cần. QA hiện có rút ngắn timer hoặc dịch đồng hồ riêng, còn mô phỏng P1–P4 trên giao diện là việc tiếp theo.

### Quy ước tiếp tục

Ưu tiên Sol Medium/High, hạn chế Astra. Làm thẳng từ commit đã bàn giao, dùng prompt và báo cáo ngắn, tận dụng kết quả đã có. Đối với tác vụ triển khai được giao, tự động commit và push sau khi kiểm thử đạt và rà soát diff, không tách thêm bước duyệt commit. Giữ repository Private và nhánh `main` nguyên trạng. Dùng push thường, tránh force-push. Giữ database và volumes, tránh reset, xóa hoặc import lại dữ liệu thật. Thêm migration mới cho thay đổi schema. Tách ảnh, log, fixture đầu ra, dữ liệu cá nhân và cấu hình môi trường cục bộ khỏi commit. Mỗi hướng dẫn PowerShell cần ghi rõ cách chạy, kết quả mong đợi và điểm dừng khi lỗi.
