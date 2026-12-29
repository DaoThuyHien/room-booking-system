# Kiểm thử chính sách thời gian P1

> **Phạm vi phiên bản** · Tài liệu mô tả một mốc phát triển trước V28. Đối chiếu [quy tắc hiện hành](../business-process/README.md) trước khi sử dụng. Để chạy thử, xem [Quick Demo](../deployment/DEMO-MODE.md) và giữ nguyên nhánh đang dùng.

Quy định hiện hành: [THOI-GIAN-P1.md](../archive/THOI-GIAN-P1.md). Tất cả giờ theo Việt Nam.

## Chạy lại

Xem [mục lục kiểm thử](../../tests/README.md) để chuẩn bị cơ sở dữ liệu QA, dữ liệu mẫu và biến môi trường cho Playwright.

```powershell
cd backend
mvn verify
cd ..
python tests/integration/api_p1.py --report work/api.json
```

Bộ REST đầy đủ cần thời điểm hiện tại thuộc giờ làm việc PĐT. Ngoài giờ, chương trình chạy các ca điều kiện đăng ký, xác nhận và chặn xét duyệt ngoài giờ, đồng thời thông báo rõ các ca phê duyệt chưa chạy. Không bỏ qua ràng buộc giờ thật để ép kết quả PASS.

Timer xác nhận có thể rút ngắn trong demo:

```powershell
$env:CONFIRMATION_DURATION = "PT10S"
docker compose up -d --force-recreate backend
python tests/integration/api_p1.py --timers --report work/timers.json
Remove-Item Env:\CONFIRMATION_DURATION
docker compose up -d --force-recreate backend
```

Giá trị mặc định là PT8H. Biến này không rút ngắn 3/6 giờ làm việc PĐT. Mỗi đơn giữ chu kỳ đã lưu khi gửi, kể cả sau restart.

```powershell
python tests/integration/pdt_sla_live.py --restart-camunda
cd tests
npm ci
npx playwright install chromium
npm test
```

`pdt_sla_live.py` chỉ dùng database Docker demo: tạo đơn riêng, xác nhận thật, lưu fixture deadline ngắn vào đúng đơn kiểm thử rồi quan sát service task/timer Camunda thật; không đặt trạng thái chấp thuận hoặc tạo lịch bằng SQL. Đây là kiểm thử thực thi hai giai đoạn SLA và restart, không phải chờ 6 giờ đồng hồ. Phép tính 3/6 giờ làm việc được kiểm tra riêng bằng fixed clock trong Java. Chương trình hủy đơn của mình khi kết thúc, không xóa lịch sử hoặc dữ liệu khác.

## Bằng chứng của lần cập nhật thời gian

- Maven: 39 kiểm thử quy tắc, calendar, token deadline cũ/mới và BPMN; không lỗi.
- REST với Camunda thật, chu kỳ token PT10S: 5/5 nhóm thành công, gồm xoay token, token cũ/hết hạn, không tự duyệt và chặn quyết định PĐT ngoài giờ.
- SLA Camunda: nhắc và cảnh báo đúng một lần, giữ pending, không có lịch mượn tự động; fixture riêng cho callback hai giai đoạn.
- Build React thành công; Chromium kiểm tra sinh viên gửi, CVHT xác nhận ngoài giờ và giao diện PĐT không cho quyết định ngoài giờ.
- Các ca phê duyệt thật trong giờ làm việc cần chạy lại vào giờ làm việc; không gán kết quả 14/14 của phiên chính sách cũ cho chính sách mới.

Chưa xác minh trực tiếp Windows. P2–P4, SMTP và StudentHub thật không thuộc phạm vi. Ảnh cũ trong `GIAO-DIEN.md` minh họa bố cục; quy định thời gian áp dụng theo đặc tả mới.
