# Đối chiếu nghiệp vụ P1 với tài liệu nguồn

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Tài liệu này là đặc tả đối chiếu và tiêu chí nghiệm thu; không mặc nhiên khẳng định mọi tiêu chí đã được chạy kiểm thử. Phạm vi được chốt bởi yêu cầu người dùng: chỉ **P1 – Đăng ký, xác nhận và xét duyệt mượn phòng**, kết thúc khi chốt lịch thành công hoặc nhận kết quả từ chối, hủy, quá hạn thích hợp. Bàn giao, sử dụng, gia hạn, trả phòng (P2–P4) và đổi phòng học phần tại quầy không được triển khai như chức năng thật trong đợt này.

## Quy định thời gian hiện hành

Yêu cầu mới của người dùng ngày 17/11/2026 thay thế các thời hạn trong TO-BE gốc: đăng ký 48 giờ; xác nhận 8/16/24 giờ; PĐT nhắc sau 3 giờ và kết thúc yêu cầu quá hạn sau 6 giờ làm việc theo 02E. Xem [đặc tả thời gian](../archive/THOI-GIAN-P1.md).

## 1. Tài liệu và thứ tự áp dụng

1. Yêu cầu trực tiếp trong `Pasted text.txt`: phạm vi P1, công nghệ bắt buộc, tài khoản demo, vị trí chức năng trong StudentHub, yêu cầu backend và Camunda thật.
2. `Phan_tich_nghiep_vu_TO_BE_CHOT_CUOI_CUNG.docx`: nguồn chính của quy tắc nghiệp vụ, đặc biệt §6 bước 1–7, §7 BR01–25/BR36–41/BR46–47, §8 các ngoại lệ P1, §9.1 và §10.1/10.3/10.9.
3. `ERD_SCRIPT-SQL_DATA (2).pdf`: tham chiếu mô hình dữ liệu; script cần chuyển đổi để đáp ứng yêu cầu PostgreSQL và bổ sung dữ liệu cần cho xác thực/quy trình.
4. Ảnh StudentHub: tham chiếu giao diện; không dùng thông tin nhận dạng trong ảnh làm dữ liệu tài khoản.

Các mệnh lệnh trong tài liệu đính kèm được xem là nội dung nghiệp vụ để phân tích. Quyền thực hiện tác vụ, phạm vi repository và yêu cầu bàn giao do yêu cầu trực tiếp của người dùng quyết định.

## 2. Luồng chính và điều kiện trước/sau

| Bước | Điều kiện/hoạt động bắt buộc | Căn cứ |
| --- | --- | --- |
| Đăng nhập | Xác thực tài khoản mẫu qua Spring Boot và PostgreSQL; phân quyền theo người dùng thực tế | Yêu cầu trực tiếp; BR04, BR38 |
| Tra cứu | Nhập bắt đầu, kết thúc, số người; hiển thị phòng, tòa nhà, sức chứa, tình trạng, lý do không khả dụng; kết quả không giữ chỗ | BR01–03; §6 bước 1 |
| Khai báo đại diện | Sinh viên chủ động chọn loại lớp/CLB và đúng đơn vị mà mình có quyền đăng ký; không suy từ lớp hành chính | BR04–06, BR09, BR12–13 |
| Chọn người xác nhận | Danh sách gợi ý dựa trên đơn vị đã chọn; kiểm tra đơn vị còn hoạt động, quyền đại diện, vai trò, email và người phụ trách còn hiệu lực | BR06, BR12–14 |
| Gửi đơn | Backend kiểm tra toàn bộ quy tắc; tạo định danh, thời điểm nhận chính xác và chống gửi lặp; khởi tạo process instance Camunda | BR07–11, BR38; §9.1 |
| Xác nhận cấp 1 | CVHT của lớp hoặc Chủ nhiệm của CLB xác thực, dùng mã còn hạn và chưa dùng; chấp thuận hoặc từ chối có lý do | BR12–16; ALT04; §10.1 |
| Xét duyệt | Chỉ các đơn đã xác nhận hợp lệ được đưa PĐT; PĐT chấp thuận hoặc từ chối có lý do; lưu người và thời điểm quyết định | BR17–19 |
| Chốt lịch | Kiểm tra lại phòng/lịch mới nhất trong transaction chống xung đột; chỉ APPROVED sau khi ghi lịch thành công | BR20–21; EX03 |
| Thông báo | Ghi outbox và lịch sử; gửi lại thông báo không tạo lại lịch, đơn hoặc quyết định | BR22, BR37–38; EX02, EX11 |

Luồng UI của sinh viên là **Thủ tục hành chính → Tạo yêu cầu → Loại yêu cầu → Mượn phòng học / hội trường**. Đơn đã gửi nằm trong **Thủ tục hành chính → Danh sách yêu cầu**. Không thêm một menu mượn phòng độc lập ở thanh bên.

## 3. Quy tắc thời gian và lịch phòng

- **48 giờ**: `startAt >= submittedAt + 48 giờ`, kiểm tra ở lần gửi đơn và lần gửi lại nội dung sửa đổi. Đây là hạn đăng ký, không phải điều kiện bắt đơn phải còn cách 48 giờ tại thời điểm PĐT quyết định; áp dụng lại tại chốt lịch sẽ làm mất hiệu lực các đơn được gửi đúng hạn nhưng xử lý sau đó. Căn cứ: yêu cầu mới 17/11/2026 thay thế hạn trong BR07.
- Mỗi buổi nằm trong **07:00–19:00, thứ Hai–thứ Bảy**, có giờ kết thúc sau giờ bắt đầu. Hạn 48 giờ áp dụng cho buổi đầu tiên. Khoảng từ ngày đầu đến ngày cuối phải không chứa Chủ nhật.
- Dùng múi giờ nghiệp vụ **Asia/Ho_Chi_Minh (UTC+07:00)** cho giờ hoạt động, ngày trong tuần và hiển thị; PostgreSQL lưu instant có múi giờ. Mốc thời gian do backend cấp, không tin đồng hồ trình duyệt. Đây là quyết định kỹ thuật phục vụ địa điểm UET; tài liệu không định nghĩa tên timezone.
- `attendeeCount > 0` và không vượt sức chứa. Phòng phải hoạt động, không bảo trì, không khóa. Không yêu cầu người dùng chọn thiết bị tiêu chuẩn (BR01, BR05, BR10).
- Kiểm tra mọi lịch chiếm dụng hợp lệ: lịch học mẫu, lịch mượn đã chốt, lịch đổi phòng mẫu, khóa/bảo trì theo khoảng thời gian. Yêu cầu chờ không phải lịch giữ chỗ (BR03, BR10, BR20).
- Hai lượt cùng phòng cách nhau **ít nhất 15 phút**; đúng 15 phút được chấp nhận. Với khoảng nửa mở `[start, end)`, xung đột có đệm được xác định bởi `candidateStart < occupiedEnd + 15m AND candidateEnd > occupiedStart - 15m`. Không cộng đệm cả hai phía của cả hai khoảng rồi vô tình yêu cầu 30 phút (BR39).
- Tra cứu và gửi đơn không tạo quyền chiếm dụng. Trước khi chốt lịch phải khóa/serialize theo phòng và kiểm tra mới nhất; ràng buộc ở CSDL là lớp bảo vệ bổ sung (BR20, EX03, EX11).
- Phê duyệt đồng thời hai đơn xung đột: tối đa một đơn được chốt toàn bộ các buổi. Đơn còn lại nhận lý do xung đột để sửa hoặc phối hợp (BR21).

## 4. Xác nhận cấp 1 và timer Camunda

Mốc gốc `t0` là lúc phát hành liên kết xác nhận đầu tiên của revision hiện tại.

| Thời điểm | Hành động bắt buộc |
| --- | --- |
| `t0` | Phát hành token mới, lưu hash, outbox email xác nhận; token hiệu lực 8 giờ |
| `t0 + 8h` | Nếu chưa quyết định: vô hiệu token cũ, phát hành token mới, nhắc lần 1 |
| `t0 + 16h` | Nếu vẫn chưa quyết định: vô hiệu token cũ, phát hành token mới, nhắc lần 2 |
| `t0 + 24h` | Nếu vẫn chưa quyết định: token cuối hết hạn, ngừng nhắc tự động, ghi quá hạn và thông báo sinh viên; không chuyển PĐT |

Yêu cầu mới thay thời hạn của BR14–16, ALT05, §10.1: “Sau 24 giờ chưa xác nhận, ngừng nhắc tự động, ghi nhận quá hạn và thông báo cho sinh viên; không được tự động phê duyệt.”

Các bất biến:

- Timer do Camunda điều phối. Có thể giảm thời lượng qua cấu hình demo để kiểm thử; giá trị mặc định phải là 8 giờ và không thay đổi quy tắc hai lần nhắc.
- Token phải gắn đơn, revision và người phụ trách; chỉ lưu hash cho mục đích xác thực. Xem link không phải hành động chấp thuận. Quyết định cần đăng nhập đúng người có thẩm quyền và xác nhận rõ ràng (BR14, §10.1).
- Mã chỉ dùng một lần, không chấp nhận khi hết hạn, đã dùng, đã bị thay thế hoặc đơn/revision không còn chờ cấp 1.
- Quyết định và timer tranh chấp cùng lúc phải được serialize; không phát hành nhắc sau quyết định hợp lệ và không cho token hết hạn ra quyết định.
- Gửi email lỗi phải được ghi nhận và cho retry; retry delivery cùng một message không tạo thêm token, quyết định hoặc lịch (EX02, BR22, EX11).
- Outbox demo phải ghi rõ là mô phỏng, không đánh dấu là đã gửi email thật nếu chưa cấu hình SMTP.

## 5. PĐT, thứ tự ưu tiên và không phản hồi

Hàng đợi chỉ chứa đơn đã có xác nhận cấp 1 của revision hiện tại. Thứ tự là:

1. Thời điểm backend tiếp nhận đăng ký tăng dần.
2. Nếu bằng nhau, thời điểm xác nhận cấp 1 tăng dần.
3. Nếu vẫn bằng nhau, mã yêu cầu tăng dần.

Căn cứ BR17, BR19, BR41; BR41 nêu “Nếu trùng thời điểm, hệ thống dùng thời điểm xác nhận và mã yêu cầu làm căn cứ sắp thứ tự”. Các đơn chưa xác nhận không chặn hàng đợi PĐT. Thứ tự ưu tiên không trao quyền ghi đè một lịch đã chốt.


PĐT từ chối bắt buộc có lý do không rỗng (BR18). Cấp 1 cũng ghi lý do khi từ chối theo ALT04. Kết quả quyết định phải lưu riêng với kết quả ghi lịch: PĐT đồng ý nhưng lịch vừa bị chiếm không được hiển thị là đặt phòng thành công.

## 6. Chỉnh sửa, gửi lại và hủy trong P1

| Tình huống | Xử lý theo TO-BE |
| --- | --- |
| Đơn bị cấp 1 hoặc PĐT từ chối | Cho chọn kết thúc hoặc sửa/gửi lại. Kiểm tra lại như đơn mới; revision mới phải có xác nhận cấp 1 mới trước PĐT. Giữ lịch sử revision cũ. |
| Sửa nội dung quan trọng sau xác nhận | Vô hiệu quyền dùng kết quả xác nhận cũ cho nội dung mới; kiểm tra và xác nhận/xét duyệt lại. |
| Sửa sau khi đã chốt lịch | Không âm thầm thay snapshot/lịch cũ. Tạo revision/yêu cầu điều chỉnh, giữ lịch đang được bảo vệ cho tới khi có kết quả điều chỉnh rõ ràng. Chỉ thay lịch atomically khi revision mới được duyệt, nếu thất bại thì giữ lịch cũ. |
| Sinh viên hủy đơn chờ | Kiểm tra chính chủ/trạng thái, kết thúc workflow đang chờ, vô hiệu token, ghi audit và thông báo. |
| Sinh viên hủy lịch đã chốt trước bàn giao | Chỉ chính chủ và hủy hợp lệ; giải phóng lịch trong cùng transaction với trạng thái và audit. |
| PĐT muốn hủy/đổi lịch đã chốt | Không cấp quyền đơn phương thực hiện. |
| Sau bàn giao | Không thuộc bản P1; tài liệu yêu cầu đi qua quy trình trả phòng thay vì hủy trực tiếp. |

Căn cứ: BR18–19, BR23–25, ALT04, ALT06, ALT08–09. Điều kiện chính xác của “được phép” sửa/hủy chưa được tài liệu định lượng đầy đủ; quyết định bảo thủ cho P1 là chỉ trước giờ bắt đầu và chưa bàn giao, không sửa lịch chốt tại chỗ. Nếu một biến thể chưa triển khai, README phải nói rõ thay vì tuyên bố đã bao phủ toàn bộ P1.

## 7. Danh mục luồng thay thế/ngoại lệ P1

| Mã nguồn | Trường hợp | Kết quả cần quan sát |
| --- | --- | --- |
| ALT01 | Phòng thiếu sức chứa, bận, có đệm, bảo trì/khóa | Hiển thị lý do và không cho chọn/gửi hợp lệ |
| EX01 | Không đủ điều kiện/quyền đại diện | Từ chối trước khi gửi tới người xác nhận |
| ALT02 | Thiếu dữ liệu, sai giờ/ngày, dưới 48h, trùng lịch | Backend trả lý do để chỉnh sửa |
| ALT03 | Người xác nhận/email không khớp đơn vị | Không gửi email, yêu cầu chọn lại |
| EX02 | Gửi email thất bại/token hết hạn | Ghi lỗi/retry; timer thay token có giới hạn; không tự phê duyệt |
| ALT04 | Cấp 1 từ chối | Lưu người, thời điểm, lý do; thông báo; cho sửa/gửi lại hợp lệ |
| ALT05 | Cấp 1 im lặng | Nhắc tại 8h, 16h; quá hạn 24h, không tới PĐT |
| ALT06 | PĐT từ chối | Lý do bắt buộc; cho sửa/gửi lại qua cấp 1 |
| ALT07 | PĐT im lặng | Nhắc sau 3 giờ làm việc. Sau 6 giờ chưa có quyết định, kết thúc ở `REVIEW_EXPIRED` |
| EX03 | Lịch/phòng thay đổi trước chốt | Không ghi lịch xung đột; thông báo điều chỉnh/phối hợp |
| ALT08 | Sửa nội dung quan trọng | Kiểm tra/xác nhận lại; bảo toàn lịch cũ tới kết quả điều chỉnh |
| ALT09 | Chủ đơn hủy trước bàn giao | Hủy hợp lệ, giải phóng lịch nếu có, thông báo/audit |
| EX11 | Mất kết nối, retry, thao tác lặp | Idempotency; không trùng đơn/lịch/quyết định, đọc lại kết quả thực tế |
| EX14 | TKB đổi sau chốt | Giữ lịch chốt, cảnh báo riêng, không tạo hai lịch ACTIVE xung đột |

ALT10–12, EX04–10 và EX13 thuộc P2–P4. ALT13/EX12 là đổi phòng tại quầy độc lập, không đi qua P1. P1 phải đọc các lịch hợp lệ do nghiệp vụ này tạo, nhưng bản này không cung cấp quy trình đổi phòng tại quầy.

## 8. Thời khóa biểu thay đổi sau chốt lịch

BR02, BR20–21, BR46–47, EX14 và §10.9 yêu cầu bảo toàn lịch mượn đã được xác nhận. Khi mô phỏng import TKB:

- Nếu không xung đột, ghi lịch học hợp lệ như bình thường.
- Nếu xung đột lịch chốt/đệm, lưu bản ghi đề xuất TKB hoặc bản ghi conflict ở trạng thái chờ xử lý; không đưa thành lịch chiếm dụng ACTIVE cùng với lịch đã chốt.
- Tạo cảnh báo/outbox cho PĐT; lưu nguồn, nội dung và thời điểm import. Giữ nguyên phòng/giờ/trạng thái của booking đã chốt.
- Ưu tiên tìm phương án khác cho lớp học phần. Không giải phóng lịch mượn nếu thiếu đồng ý của chủ đơn; phương án phối hợp đầy đủ nằm ở luồng bổ sung, không phải quyền PĐT hủy trực tiếp.

## 9. Mâu thuẫn, thiếu dữ liệu và cách giải quyết

| Nội dung | Tài liệu/điểm khác biệt | Cách giải quyết đề xuất |
| --- | --- | --- |
| CSDL | PDF dùng `CREATE DATABASE ... CHARACTER SET`, `AUTO_INCREMENT`, `ENUM`, `ENGINE=InnoDB`, `UNSIGNED`, MySQL; người dùng yêu cầu PostgreSQL 17 | Ưu tiên yêu cầu trực tiếp. Viết migration PostgreSQL (identity, check constraints, timestamptz, JSONB); không chạy nguyên script MySQL. Giữ ý nghĩa các quan hệ. |
| Phạm vi | TO-BE và PDF bao gồm toàn bộ P1–P4, sự cố, gia hạn, ảnh trả phòng | Chỉ triển khai P1 theo yêu cầu trực tiếp; thiết kế mở rộng nhưng không đưa nút P2–P4 giả thành chức năng thật. |
| Xác thực | `users` trong PDF không có password hash hay session; vai trò dùng chung TEACHER cho người xác nhận | Bổ sung BCrypt/Argon2 password hash, session/token, vai trò hoặc thuộc tính phân biệt CVHT/Chủ nhiệm; kiểm tra thẩm quyền qua organization, không chỉ qua vai trò. |
| Camunda | ERD không có process instance key, task/correlation/outbox workflow | Bổ sung liên kết đơn/revision với process instance và dữ liệu idempotency, giữ key chính xác (Java long/JSON string nếu cần). |
| Quá hạn L1 | Enum trạng thái trong PDF không có trạng thái quá hạn xác nhận | Bổ sung trạng thái/thuộc tính rõ ràng, phân biệt với REJECTED và CANCELLED. Không hiểu quá hạn là đã duyệt. |
| TKB xung đột | `room_calendar` đơn thuần không có nơi lưu lịch TKB đề xuất bị xung đột | Bổ sung vùng staging/conflict; không phá ràng buộc tránh trùng để cố insert TKB mới. |
| Ưu tiên | SQL sample không lưu thời điểm xác nhận/tiếp nhận riêng ngoài audit và approval | Bảo đảm lưu timestamps chính xác, ổn định; sắp theo BR41. |
| Dữ liệu mẫu | PDF dùng ID 1/3/4/5 và ngày cố định 2026-12-01/02, không cung cấp tài khoản đăng nhập hoạt động | Tạo seed demo nội bộ, không dùng dữ liệu cá nhân thật; tài khoản bắt buộc `demo@vnu.edu.vn`, tên `Sinh viên Demo`, mã `SV-DEMO-01`. Các ngày demo cần chọn được tương lai khi chạy. |
| Hủy bởi PĐT | PDF có `cancellation_kind='PDT'` | Không coi enum này là quyền PĐT hủy lịch chốt. P1 không cung cấp hành động đơn phương hủy/đổi đã chốt (BR21). |
| Sửa lịch chốt | PDF `revision_no` đơn lẻ chưa đủ bảo toàn snapshot lịch cũ | Dùng phiên bản bất biến/yêu cầu thay thế liên kết booking gốc; thay lịch transactionally khi revision mới được duyệt. |
| PĐT SLA | Yêu cầu mới thay thế ALT07 gốc | Nhắc sau 3 giờ. Hết hạn sau 6 giờ làm việc nếu chưa có quyết định cấp 2. |
| Ảnh trả phòng | PDF comment “demo lưu 1 ảnh” trái TO-BE tối thiểu 3 ảnh | Ngoài phạm vi P1; khi mở rộng P4 phải theo TO-BE, dùng bảng ảnh nhiều bản ghi và ngoại lệ an toàn. |
| HANDED_OVER | TO-BE dùng HANDED_OVER, enum PDF không có | Ngoài phạm vi P1; lưu ý bắt buộc bổ sung khi mở rộng P2. |

## 10. Tiêu chí kiểm thử tối thiểu

- Đăng nhập đúng/sai mật khẩu, BCrypt/Argon2 trong DB; student không đọc/quyết định đơn người khác; CVHT không xác nhận đơn CLB và ngược lại; chỉ PĐT được duyệt cấp 2.
- 48 giờ đúng ngưỡng được chấp nhận; thiếu một đơn vị thời gian bị từ chối. 07:00/19:00 đúng biên; Chủ nhật, qua đêm, kết thúc trước bắt đầu bị từ chối.
- Đại diện hợp lệ cho lớp và CLB; membership có `can_book=false`; approver không thuộc đơn vị; email thiếu/sai.
- Sức chứa đúng ngưỡng; phòng bảo trì/khóa; lịch CLASS/BOOKING/đổi phòng; đệm 14 phút bị từ chối và 15 phút được phép.
- Gửi cùng idempotency key nhiều lần chỉ tạo một đơn và một process instance.
- Xác nhận hợp lệ, từ chối, token dùng lại, token cũ sau nhắc, token quá hạn, sai người; tại 8h/16h nhắc đúng hai lần, tại 24h quá hạn, không có task PĐT.
- PĐT không thể quyết định trước cấp 1; từ chối rỗng bị chặn; chờ quá SLA vẫn pending; hàng đợi theo BR41.
- Tạo hai yêu cầu cùng khung trước khi một được duyệt; khi phê duyệt đồng thời chỉ một đơn có các buổi ACTIVE. Đơn còn lại bị chặn hoặc báo xung đột. Retry worker không tạo thêm lịch/outbox.
- Từ chối → sửa/gửi lại → xác nhận mới → PĐT; quyết định/token của revision cũ không dùng cho revision mới.
- Hủy đơn chờ; hủy đơn đã chốt hợp lệ trước bàn giao; PĐT không tự hủy. Điều chỉnh lịch chốt thất bại giữ nguyên lịch cũ.
- Import TKB xung đột sau chốt: cảnh báo/conflict, lịch mượn giữ nguyên, không có hai chiếm dụng hợp lệ xung đột.
- Email demo/retry lỗi không ảnh hưởng kết quả duyệt; thông báo và audit hiển thị đúng người, giờ, quyết định; UI ghi rõ hệ thống mô phỏng phục vụ học tập.

Các kết quả kiểm thử đã chạy và giới hạn môi trường phải được ghi riêng trong README/báo cáo chạy thực tế. Có Docker Compose/BPMN hợp lệ không đồng nghĩa đã kiểm thử thành công toàn bộ luồng tích hợp trên Camunda.

## Một đơn với nhiều buổi sử dụng

| Hình thức | Các buổi backend sinh theo giờ Việt Nam |
| --- | --- |
| `SINGLE_DAY` | Một ngày, từ giờ bắt đầu đến giờ kết thúc. Đây cũng là mặc định cho client và đơn cũ. |
| `CONSECUTIVE_DAYS` | Ngày đầu đến 19:00, ngày giữa 07:00–19:00, ngày cuối từ 07:00 đến giờ trả. Giờ trả ngày cuối có thể sớm hơn giờ đến ngày đầu. |
| `DAILY_WINDOW` | Cùng một khung giờ mỗi ngày trong khoảng đã chọn. Phòng có thể được sử dụng vào khung giờ khác nếu đủ khoảng đệm. |

Hai hình thức nhiều ngày yêu cầu ngày cuối sau ngày đầu. Từng buổi phải có thời lượng dương. Tra cứu, gửi đơn và chốt lịch kiểm tra cùng một phòng trên tất cả buổi, bao gồm mọi khoảng thời khóa biểu đã ghi nhận. Lịch dự kiến chỉ thể hiện nhu cầu. Đơn nhiều ngày liên tiếp cũng phải đóng phòng mỗi tối.

### API và migration

- `GET /api/rooms`, `POST /api/requests` và `PATCH /api/requests/{id}` nhận thêm `bookingMode`. Hai trường `startAt` và `endAt` lần lượt là thời điểm bắt đầu buổi đầu và kết thúc buổi cuối, có UTC offset. Ví dụ với `CONSECUTIVE_DAYS`, `2026-11-27T15:00:00+07:00` đến `2026-11-28T10:00:00+07:00` tạo hai buổi 15:00–19:00 và 07:00–10:00.
- API chi tiết đơn trả `bookingMode` và `sessions[]` theo thứ tự thời gian, mỗi buổi có `id`, `roomId`, `startAt`, `endAt`. Trường `academicWindow` của `GET /api/time-policy` cung cấp phạm vi thời khóa biểu đã được xác nhận để frontend hiển thị thông tin. `GET /api/rooms` trả `timetableCovered` riêng với `available`. Tất cả lịch học đã ghi nhận đều được kiểm tra, kể cả ngoài khoảng ngày đã xác nhận độ phủ.
- Khi khởi động backend, Flyway V8 gắn `SINGLE_DAY` và sao chép chính xác hai mốc cũ vào một dòng `booking_sessions` cho mỗi đơn. Phòng của buổi được xác định qua `booking_requests.room_id`. `room_calendar` tiếp tục lưu lịch chính thức và cho phép nhiều buổi cùng đơn. Khóa ngoại nối lịch chốt với đúng buổi đề xuất. ID và trạng thái lịch hiện có được bảo toàn. Dùng lại cùng thư mục Compose và volume PostgreSQL hiện tại khi cập nhật.
- Camunda điều phối theo ID đơn. Một lần xác nhận, một quyết định PĐT, một lần chốt. FIFO so sánh các buổi thực tế có giao nhau kể cả đệm. Worker khóa phòng, kiểm tra mọi buổi rồi ghi lịch bằng một lệnh SQL trong giao dịch chuyển trạng thái. Khi điều chỉnh, lịch gốc chỉ được thay thế sau khi toàn bộ lịch mới hợp lệ.

### Phạm vi phòng theo đối tượng đại diện từ V23

- **Tập thể lớp** và **Câu lạc bộ** tra cứu và mượn trong phạm vi 83 phòng thường. **Khác** được tra cứu trong phạm vi 105 địa điểm khi sinh viên có quyền đại diện cho một nhóm học thuật đã được phân công giảng viên phụ trách. Gửi đơn và điều chỉnh kiểm tra tên nhóm, họ tên, email và vai trò với phân công đó. Danh sách khả dụng vẫn phụ thuộc thời gian, sức chứa, lịch và an toàn.
- `GET /api/rooms` nhận `representativeType=CLASS|CLUB|OTHER`. Xét duyệt, chốt lịch và đổi phòng P2/P3 kiểm tra lại phạm vi từ đại diện của đơn. Kiểm tra trùng tài nguyên dựa vào mã phòng đã chuẩn hóa và các thành phần của phòng ghép. Phòng ghép có thành phần chưa xác minh sẽ không được đề xuất.
- Camunda dùng quy trình P1 hiện có với giảng viên phụ trách ở bước xác nhận cấp 1. Trong Demo Mode, các phiên liên tiếp thuộc cùng đơn trong cùng phòng có thể gặp nhau ở nửa đêm. Phiên của đơn khác tiếp tục chịu ràng buộc đệm 15 phút.

### Điểm tích hợp cho P2–P4

Các nhóm sau có thể dùng ID đơn cho bàn giao/trả chính thức và `booking_sessions.id` cho thao tác từng ngày. Với một ngày, có một lần giao và một lần trả. Với nhiều ngày liên tiếp, giao ngày đầu, ghi nhận mở/đóng và kiểm tra từng ngày, trả ngày cuối. Với khung giờ cố định, giao/trả theo từng buổi. Chỉ kết thúc đơn sau khi đủ các thao tác cần thiết của tất cả buổi. Những trạng thái và thao tác này thuộc phạm vi triển khai sau P1.
