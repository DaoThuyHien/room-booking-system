# Chuẩn bị ba hồ sơ P1–P4 trên website thuyết trình

Công cụ thêm `MINHHOA-P4-01` trả phòng thông thường, `MINHHOA-P4-02` hoàn tất sau gia hạn và `MINHHOA-P4-03` hoàn tất sau xử lý sự cố thiết bị. Mỗi hồ sơ có nhãn **Dữ liệu lịch sử minh họa**, quyết định mẫu của tài khoản demo, lịch, biên bản, ảnh sơ đồ minh họa và kết quả. Đây là dữ liệu trình bày, tách khỏi các đơn QA đã thật sự chạy qua Camunda.

Công cụ kiểm tra đủ năm tài khoản demo, chọn lịch quá khứ và phòng phù hợp với Normal Mode. Apply dùng giao dịch và mã nguồn minh họa cố định. Công cụ giữ các yêu cầu, tài khoản, lịch và trạng thái phòng hiện có. Các hồ sơ minh họa không phát workflow, nhắc hạn, notification hoặc email.

## 1. Preview

Sau khi cập nhật website chính lên V20, chạy **một dòng PowerShell** từ repository. Kết quả mong đợi là ba dòng có `ADD` hoặc `SKIP` và không có ghi dữ liệu. Chỉ tiếp tục khi project/database đúng và danh sách phù hợp. Nếu lỗi schema, phòng hoặc trùng mã, dừng và giữ dữ liệu. Nếu project chính khác `studenthub-p1`, truyền cùng `-Project <tên-project-chính>` vào Preview, Apply, Verify và dùng project đó khi sao lưu.

```powershell
.\tools\demo\p4-history.ps1 -Action Preview
```

## 2. Sao lưu

Dán **nguyên khối** tại cửa sổ PowerShell sẽ dùng để Apply. Tiếp tục khi danh mục backup đọc được và `$backup` trỏ đến file tồn tại. Nếu lỗi, kiểm tra đúng project, PostgreSQL và dung lượng đĩa. Giữ bản sao lưu cục bộ trong `.data`.

```powershell
$dump = 'before-p4-illustrations-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
New-Item -ItemType Directory -Force .data | Out-Null
docker compose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw 'Sao lưu thất bại. Dừng.' }
docker compose exec -T postgres pg_restore --list "/tmp/$dump"
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được bản sao lưu. Dừng.' }
docker compose cp "postgres:/tmp/$dump" ".data/$dump"
if ($LASTEXITCODE -ne 0 -or !(Test-Path ".data/$dump")) { throw 'Chưa sao chép được bản sao lưu. Dừng.' }
$backup = (Resolve-Path ".data/$dump").Path
$backup
```

## 3. Apply và Verify

Khi bạn chọn nhập, chạy **từng dòng**. Apply báo `COMMIT`, hoặc `SKIP` cho mã đã có. Verify phải thấy ba hồ sơ `COMPLETED`, mỗi hồ sơ có hai quyết định, ít nhất một ảnh và ba cột kiểm tra cuối bằng `t`. Nếu Apply lỗi thì giao dịch rollback. Xem lỗi, giữ backup và xác minh trạng thái trước khi chạy lại.

```powershell
.\tools\demo\p4-history.ps1 -Action Apply -BackupPath $backup
.\tools\demo\p4-history.ps1 -Action Verify
```

Mở `http://localhost:5173`, đăng nhập demo Sinh viên và mở mã `MINHHOA-P4` trong **Danh sách yêu cầu**. Nhân viên xem kết quả trong tab **Trả phòng**, bộ lọc **Đã hoàn tất**. Giữ nhãn minh họa khi trình bày.

Cloud QA đã chạy Preview, Apply, Apply lần nữa và Verify trên database Normal Mode cô lập. Công cụ chưa chạy trên website chính Windows.
