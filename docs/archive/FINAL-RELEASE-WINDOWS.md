# StudentHub Demo · FINAL RELEASE trên Windows

Áp dụng cho website đang chạy ở project `studenthub-p1`, repository `kimanh15/room-booking-system`, nhánh `studenthub-p1-p2-recovered`. Release gồm các bổ sung xét duyệt PĐT, CLB, email, card sinh viên, thiết bị minh họa và Flyway V23. Dùng cùng một cửa sổ PowerShell tại thư mục repo. Cần Docker Desktop với Linux containers, Compose v2.24.4 trở lên và Python 3 cho mục 8. Các lệnh dùng database và tài khoản PostgreSQL `studenthub`, API cổng 8080 và giao diện cổng 5173 theo cấu hình mặc định.

## 1. Xác nhận repository và project đang chạy

Dán **nguyên khối**. Kiểm tra remote, nhánh, SHA và các dịch vụ chính. Dừng nếu repo, database, volume hay container khác mục tiêu hoặc working tree có thay đổi.

```powershell
$ErrorActionPreference = 'Stop'
$branch = 'studenthub-p1-p2-recovered'
function Invoke-ReleaseCompose {
    & docker compose -p studenthub-p1 @args
    if ($LASTEXITCODE -ne 0) { throw "Compose studenthub-p1 lỗi ($LASTEXITCODE)." }
}
$remote = git remote get-url origin
if ($LASTEXITCODE -ne 0 -or $remote -notmatch '^((https://|ssh://git@)github\.com/|git@github\.com:)kimanh15/room-booking-system(\.git)?/?$') {
    throw 'Remote origin khác repository phát hành.'
}
$current = git branch --show-current
if ($LASTEXITCODE -ne 0 -or !$current) { throw 'Cần checkout một nhánh trước khi cập nhật.' }
$status = git status --porcelain
if ($LASTEXITCODE -ne 0 -or $status) { throw 'Kiểm tra và giữ lại thay đổi đang có trước khi cập nhật.' }
git log -1 --oneline
Write-Host "Nhánh hiện tại: $current. Nhánh phát hành: $branch"
$config = Invoke-ReleaseCompose config --format json | ConvertFrom-Json
if ($config.name -ne 'studenthub-p1' -or
    $config.services.postgres.environment.POSTGRES_DB -ne 'studenthub' -or
    $config.volumes.postgres_data.name -ne 'studenthub-p1_postgres_data' -or
    $config.volumes.camunda_data.name -ne 'studenthub-p1_camunda_data') {
    throw 'Project, database hoặc volume khác cấu hình website chính.'
}
$databaseId = Invoke-ReleaseCompose ps --status running -q postgres
$camundaId = Invoke-ReleaseCompose ps --status running -q camunda
if (!$databaseId -or !$camundaId) { throw 'Kiểm tra PostgreSQL và Camunda của website chính.' }
$mountedDb = docker inspect --format '{{range .Mounts}}{{println .Name}}{{end}}' $databaseId
if ($LASTEXITCODE -ne 0 -or $mountedDb -notcontains 'studenthub-p1_postgres_data') { throw 'Cần đúng volume PostgreSQL đang chạy.' }
$mountedCamunda = docker inspect --format '{{range .Mounts}}{{println .Name}}{{end}}' $camundaId
if ($LASTEXITCODE -ne 0 -or $mountedCamunda -notcontains 'studenthub-p1_camunda_data') { throw 'Cần đúng volume Camunda đang chạy.' }
Invoke-ReleaseCompose ps
```

## 2. Sao lưu PostgreSQL

Dán **nguyên khối**. Bản sao lưu phải đọc được bằng `pg_restore --list` và có dung lượng lớn hơn 0 ở `.data`. Nếu lỗi, kiểm tra dung lượng và trạng thái PostgreSQL.

```powershell
$dump = 'studenthub-before-v23-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump'
New-Item -ItemType Directory -Force .data | Out-Null
Invoke-ReleaseCompose exec -T postgres pg_dump -U studenthub -d studenthub -Fc -f "/tmp/$dump"
$dumpIndex = @(Invoke-ReleaseCompose exec -T postgres pg_restore --list "/tmp/$dump")
if ($dumpIndex.Count -eq 0) { throw 'Không đọc được danh mục bản sao lưu.' }
$dumpIndex | Select-Object -First 16
Invoke-ReleaseCompose cp "postgres:/tmp/$dump" ".data/$dump"
$backup = (Get-Item -LiteralPath ".data/$dump").FullName
if ((Get-Item -LiteralPath $backup).Length -le 0) { throw 'Bản sao lưu rỗng.' }
Write-Host $backup
```

## 3. Fast-forward tới bản phát hành

Dán **nguyên khối**. Khi kết thúc, SHA của HEAD phải khớp SHA đã fetch từ nhánh phát hành. Nếu nhánh cục bộ lệch, giữ nguyên để kiểm tra lịch sử.

```powershell
git fetch origin "refs/heads/$branch"
if ($LASTEXITCODE -ne 0) { throw 'Fetch nhánh phát hành thất bại.' }
$release = git rev-parse FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được SHA phát hành.' }
git show-ref --verify --quiet "refs/heads/$branch"
if ($LASTEXITCODE -eq 0) {
    git switch $branch
    if ($LASTEXITCODE -ne 0) { throw 'Không chuyển được sang nhánh phát hành.' }
    git merge --ff-only $release
    if ($LASTEXITCODE -ne 0) { throw 'Nhánh cục bộ không thể fast-forward.' }
} else {
    git switch -c $branch $release
    if ($LASTEXITCODE -ne 0) { throw 'Không tạo được nhánh phát hành.' }
}
if ((git rev-parse HEAD) -ne $release -or (git status --porcelain)) { throw 'Kiểm tra lại SHA hoặc working tree.' }
git log -1 --oneline
```

## 4. Build và nâng Flyway

Dán **nguyên khối**. Build xong mới thay container ứng dụng. Kết quả mong đợi là backend `UP`, Flyway V1–V23 thành công và frontend HTTP 200.

```powershell
Invoke-ReleaseCompose build backend frontend
Invoke-ReleaseCompose up -d --no-build --no-deps backend
$health = $null
for ($i = 0; $i -lt 60; $i++) {
    try { $health = Invoke-RestMethod 'http://localhost:8080/actuator/health' -TimeoutSec 3 } catch {}
    if ($health.status -eq 'UP') { break }
    Start-Sleep -Seconds 2
}
if ($health.status -ne 'UP') { throw 'Backend chưa UP. Xem log backend, PostgreSQL và Camunda.' }
$versions = @(Invoke-ReleaseCompose exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c 'SELECT version FROM flyway_schema_history WHERE success ORDER BY version::integer')
if (($versions -join ',') -ne ((1..23) -join ',')) { throw 'Flyway chưa có đủ V1 đến V23 thành công.' }
Invoke-ReleaseCompose up -d --no-build --no-deps frontend
$web = Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 10
if ($web.StatusCode -ne 200) { throw 'Frontend chưa trả HTTP 200.' }
Write-Host "Backend UP, Flyway V1–V23, frontend HTTP $($web.StatusCode)."
```

Nếu có lỗi, giữ volume. Chạy **một dòng** `Invoke-ReleaseCompose logs --tail 100 backend postgres camunda frontend` và xử lý lỗi đầu tiên. Sau khi backend khỏe, có thể chạy lại riêng lệnh `up` của frontend. Dùng URL thực tế nếu cổng cục bộ đã được tùy chỉnh.

## 5. CLB Demo

Dán **nguyên khối** để định nghĩa lệnh cho các mục 5–7 và chạy Preview. Preview phải báo `CLB Demo`, chủ nhiệm demo đúng phân công, 23 CLB nguồn với dataset đầy đủ và `ROLLBACK`. Dừng nếu gặp xung đột định danh hoặc sai phân công.

```powershell
function Invoke-ReleaseSeed {
    param(
        [Parameter(Mandatory)][ValidateSet('club','equipment','research')][string]$Tool,
        [Parameter(Mandatory)][ValidateSet('Preview','Apply','Verify')][string]$Mode
    )
    Invoke-ReleaseCompose cp "tools/demo/sql/setup_$Tool.sql" "postgres:/tmp/studenthub-$Tool.sql"
    Invoke-ReleaseCompose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v "mode=$Mode" -U studenthub -d studenthub -f "/tmp/studenthub-$Tool.sql"
}
Invoke-ReleaseSeed club Preview
```

Khi đã xác nhận kết quả, chạy **từng dòng**. Apply phải `COMMIT`. Verify phải thấy phân công và số CLB nguồn như khi Preview.

```powershell
Invoke-ReleaseSeed club Apply
Invoke-ReleaseSeed club Verify
```

## 6. Thiết bị minh họa

Từ FINAL POLISH, dùng [công cụ thiết bị cho 105 địa điểm](FINAL-POLISH-WINDOWS.md#4-preview-apply-và-verify-thiết-bị). Các lệnh và kết quả tham chiếu bên dưới thuộc bản FINAL RELEASE ban đầu.

Chạy **một dòng** Preview. Kết quả dự kiến là 83 phòng thường trong `authorized_rooms`. Các phòng 107-A, 201-A, 202-A, 203-A và 301-A phải hoạt động được và có danh mục hiện hành hoặc trong kế hoạch. Xác nhận phạm vi trước khi tiếp tục. Công cụ giữ danh mục đã quản lý và kiểm kê thật. Lab và phòng chức năng học thuật cần danh mục riêng do PĐT xác nhận.

```powershell
Invoke-ReleaseSeed equipment Preview
```

Khi đã xác nhận, chạy **từng dòng**. Apply phải `COMMIT`. Verify báo `entries_in_plan = 0` và năm phòng trọng tâm có `DEMO_CATALOG_READY` hoặc `EXISTING_CATALOG_OR_INSPECTION`. Báo cáo tổng và phạm vi trong Quản lý thiết bị phòng phụ thuộc danh mục đã nạp, dự kiến 105 địa điểm của bộ nguồn đầy đủ.

```powershell
Invoke-ReleaseSeed equipment Apply
Invoke-ReleaseSeed equipment Verify
```

## 7. Giảng viên nghiên cứu Demo

Chạy **một dòng** Preview. Kết quả mong đợi là `Nhóm Nghiên cứu Demo`, `Giảng viên Nghiên cứu Demo`, `research.demo@example.invalid` và `ROLLBACK`. Nếu định danh hoặc phân công xung đột, dừng để đối chiếu. Giảng viên chọn vai trò **CVHT** lúc đăng nhập. Khi mới tạo, tài khoản dùng cùng mật khẩu hiện hành của CVHT demo. Email demo nghiên cứu ở miền `example.invalid`. Dùng **Hộp thư thử** trên Demo Mode để mở liên kết xác nhận.

```powershell
Invoke-ReleaseSeed research Preview
```

Khi đã xác nhận, chạy **từng dòng**. Apply phải `COMMIT`. Verify xác nhận tài khoản, người phụ trách và quyền đại diện của sinh viên demo.

```powershell
Invoke-ReleaseSeed research Apply
Invoke-ReleaseSeed research Verify
```

## 8. Đồng bộ học vụ v6 tại Windows

Giữ nguồn CSV UTF-8 BOM tại `.data/studenthub_academic_k67_k70`. Chương trình dùng ba CSV sinh viên, đối soát lớp và phân công GVCN. Giữ các tệp tham chiếu nguồn tại đó để đối soát. Chạy Preview **nguyên khối** sau khi công cụ V23 và backup đã sẵn sàng. Nếu có lỗi lớp, ngành, email hoặc họ tên giảng viên, tra dòng `source_line` ở file Windows và sửa nguồn hoặc danh mục đã xác minh trước khi Preview lại.

```powershell
$dataDir = '.data\studenthub_academic_k67_k70'
$report = python .\tools\academic_directory\sync_v6.py --preview --data-dir $dataDir | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$report.valid) {
    $report.issues | Format-Table
    throw 'Preview v6 không đạt.'
}
$report | ConvertTo-Json -Depth 5
```

| Khóa | Sinh viên | Lớp |
| --- | ---: | ---: |
| K67 | 668 | 12 |
| K68 | 1.796 | 28 |
| K69 | 2.977 | 54 |
| K70 | 4.244 | 70 |
| Tổng | 9.685 | 164 |

Kết quả cần có 164 phân công và 15 GVCN hiện hữu, `valid: true`, danh sách lỗi rỗng và mã `plan_id`. Kiểm tra các số `*_to_retire` và `*_to_sync` trước khi xác nhận. Công cụ dùng email duy nhất và họ tên để liên kết GVCN hiện có. 13 lớp K67 và 923 sinh viên đã loại khỏi nguồn, K71 nguồn và các hồ sơ nguồn khác nằm ngoài snapshot sẽ có trạng thái `OUT_OF_SCOPE` nếu còn trong database. Hồ sơ cũ, K71-DEMO, 23 CLB nguồn, CLB Demo, danh mục giảng viên, khoa/ngành và dữ liệu minh họa được giữ. Dataset học vụ không sửa cấu hình học kỳ hay 21.376 khoảng TKB trong bộ nguồn hiện tại. Nguồn TKB chưa có lịch K71.

Chỉ chạy **nguyên khối** sau khi người vận hành đã xác nhận Preview. Dùng đúng mã `plan_id` nhìn thấy khi duyệt. Apply dự kiến báo `committed`. Nếu nguồn hoặc trạng thái đích thay đổi, Preview lại rồi xem lại kế hoạch.

```powershell
$plan = Read-Host 'Dán plan_id từ báo cáo Preview đã xác nhận'
if (!$plan -or $plan -ne $report.plan_id) { throw 'Mã plan khác Preview.' }
python .\tools\academic_directory\sync_v6.py --apply --data-dir $dataDir --reviewed-plan $plan
if ($LASTEXITCODE -ne 0) { throw 'Apply v6 thất bại. Kiểm tra kết quả và chạy Preview lại.' }
```

Sau Apply, chạy **nguyên khối**. Verify phải báo `status: verified`, `changes: 0` và cùng số liệu theo khóa.

```powershell
python .\tools\academic_directory\sync_v6.py --verify --data-dir $dataDir
if ($LASTEXITCODE -ne 0) { throw 'Verify v6 thất bại. Kiểm tra snapshot và log cục bộ.' }
```

## 9. Ba hồ sơ minh họa và kiểm tra các vai trò

Dán **nguyên khối** để đối chiếu bộ nguồn. Với bộ dữ liệu đầy đủ, kết quả dự kiến lần lượt là 105 địa điểm, 83 phòng thường, 23 CLB nguồn và 21.376 khoảng TKB. Nếu khác, xác nhận danh mục đã nạp và đúng volume trước khi nghiệm thu.

```powershell
$catalogCheck = @'
SELECT (SELECT count(*) FROM rooms WHERE listed) AS locations,
       (SELECT count(*) FROM rooms WHERE listed AND loan_authorized) AS standard,
       (SELECT count(*) FROM academic_clubs WHERE NOT is_demo) AS source_clubs,
       (SELECT count(*) FROM academic_occurrences) AS timetable_intervals;
'@
Invoke-ReleaseCompose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U studenthub -d studenthub -c $catalogCheck
```

Chạy **một dòng** Verify. Kết quả dự kiến có `MINHHOA-P4-01` trả thường, `MINHHOA-P4-02` có gia hạn, `MINHHOA-P4-03` có sự cố, đều `COMPLETED`, có hai quyết định, ảnh và các cờ kiểm tra cuối `t`. Nếu bản Windows chưa có các hồ sơ này, dùng Preview để biết mã thiếu. Chỉ chạy Apply sau khi xác nhận Preview, dùng `$backup` từ mục 2. Apply tạo mã còn thiếu theo giao dịch và giữ nguyên hồ sơ đã tồn tại.

```powershell
.\tools\demo\p4-history.ps1 -Project studenthub-p1 -Action Verify
```

Khi cần tạo các hồ sơ thiếu, chạy **từng dòng**, dừng để xem Preview trước dòng Apply.

```powershell
.\tools\demo\p4-history.ps1 -Project studenthub-p1 -Action Preview
.\tools\demo\p4-history.ps1 -Project studenthub-p1 -Action Apply -BackupPath $backup
.\tools\demo\p4-history.ps1 -Project studenthub-p1 -Action Verify
```

- **Sinh viên** xem cả ba hồ sơ đã hoàn tất, nhãn lịch sử, biên bản và ảnh. Khi tạo đơn, lớp và CLB thấy 83 phòng thuộc phạm vi thông thường. Mục **Khác** dùng nhóm/Lab và giảng viên đã cấp quyền, có thể tra cứu toàn phạm vi 105 địa điểm. Thời gian, sức chứa và trạng thái tiếp tục thu hẹp những phòng thực sự khả dụng.
- **CVHT** xem hàng đợi xác nhận lớp. Giảng viên nghiên cứu dùng cùng vai trò để xem hàng đợi của nhóm mình. **Chủ nhiệm CLB** xem hồ sơ được giao của CLB.
- **PĐT** mở popup xét duyệt và kiểm tra đại diện, người xác nhận, lịch, khả dụng. Thử bốn thẻ thống kê, bộ lọc, phân trang và lịch sử kiểm kê. PĐT chỉnh danh mục chuẩn.
- **Nhân viên phòng chờ giảng** tra lịch cả phòng thường và địa điểm học thuật, cập nhật kiểm kê thực tế, mở biên bản bàn giao và kiểm tra trả phòng.

## 10. Website chính và Demo Mode riêng

Website chính tại `http://localhost:5173`, dùng đồng hồ thật, quy tắc 48 giờ, Gmail SMTP và cấu hình hiện hành. Sau khi cập nhật, có thể dùng **một dòng** `Invoke-ReleaseCompose ps` để kiểm tra bốn dịch vụ. Khi cần khởi động project đã dừng, dùng **một dòng** `Invoke-ReleaseCompose up -d --no-build` và kiểm tra HTTP sau khi backend khỏe.

Demo Mode tại `http://localhost:15303`, API cổng 18303, project `studenthub-quick-demo`, PostgreSQL `studenthub_quick_demo`, hai volume riêng và email OUTBOX. Chạy **một dòng** Start. Nếu muốn trình diễn nhóm nghiên cứu, chạy các lệnh Preview/Apply/Verify riêng của Demo bên dưới sau khi Start. Bộ fixture do script khởi tạo nhỏ hơn danh mục chính.

```powershell
.\tools\demo\quick-demo.ps1 -Action Start
```

Dán **nguyên khối**. Chỉ tiếp tục khi đúng database, email OUTBOX và Preview hiển thị phân công Demo.

```powershell
function Invoke-QuickReleaseCompose {
    & docker compose -p studenthub-quick-demo -f compose.yaml -f tools/demo/compose/compose.quick-demo.yaml @args
    if ($LASTEXITCODE -ne 0) { throw "Compose Demo lỗi ($LASTEXITCODE)." }
}
$demoConfig = Invoke-QuickReleaseCompose config --format json | ConvertFrom-Json
if ($demoConfig.services.postgres.environment.POSTGRES_DB -ne 'studenthub_quick_demo' -or
    $demoConfig.services.backend.environment.EMAIL_MODE -ne 'OUTBOX') { throw 'Demo chưa được cô lập.' }
Invoke-QuickReleaseCompose cp tools/demo/sql/setup_research.sql postgres:/tmp/studenthub-research.sql
Invoke-QuickReleaseCompose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Preview -U studenthub -d studenthub_quick_demo -f /tmp/studenthub-research.sql
```

Sau khi xác nhận Preview, chạy **từng dòng**. Apply phải `COMMIT`, Verify phải thấy nhóm và giảng viên demo.

```powershell
Invoke-QuickReleaseCompose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Apply -U studenthub -d studenthub_quick_demo -f /tmp/studenthub-research.sql
Invoke-QuickReleaseCompose exec -T postgres psql -X -v ON_ERROR_STOP=1 -v mode=Verify -U studenthub -d studenthub_quick_demo -f /tmp/studenthub-research.sql
```

Demo vẫn kiểm tra giao nhau của các phiên, an toàn và đệm 15 phút với lượt khác. Hai phiên liền nhau qua nửa đêm của cùng đơn Demo liên tục có thể chốt trong cùng phòng. Hãy đặt một lượt bắt đầu sau khoảng 4 phút thực tế để đủ thời gian đổi vai trò. Khi kết thúc, dùng **một dòng** `.\tools\demo\quick-demo.ps1 -Action Stop`. Cả hai volume Demo được giữ.

### Kịch bản 5–10 phút

1. **Phút 0–2.** Mở website chính với PĐT. Chọn thẻ **Cần xử lý**, lọc địa điểm học thuật, mở danh mục và lịch sử gần nhất. Mở một hồ sơ lịch sử P4 của sinh viên để thấy tiến trình, biên bản và ảnh.
2. **Phút 2–4.** Ở Demo Mode, sinh viên gửi đơn cho **Nhóm Nghiên cứu Demo** hoặc **Tập thể lớp**, bắt đầu sau khoảng 4 phút. Mở cửa sổ khác, giảng viên được phân công đăng nhập vai trò CVHT, mở **Hộp thư thử** và xác nhận. PĐT kiểm tra popup rồi duyệt.
3. **Phút 4–7.** Nhân viên bàn giao trong cửa sổ ±30 phút. Trong thời gian chờ đến giờ sử dụng, mở lịch phòng đã chốt và minh họa sự khác nhau giữa phạm vi mượn. Sau khi worker chuyển sang đang sử dụng, sinh viên mở chi tiết và thử gia hạn hoặc xem trạng thái sử dụng.
4. **Phút 7–10.** Sinh viên gửi ảnh trả phòng. Nhân viên kiểm tra ảnh và biên bản, lưu kết quả, xác nhận tiếp nhận lại. Sinh viên tải lại để thấy hồ sơ hoàn tất.

## Phạm vi nghiệm thu

Cloud QA dùng PostgreSQL và Camunda cô lập với dữ liệu tổng hợp. Bộ học vụ v6 đã được kiểm tra với 9.685 sinh viên, 164 lớp, 164 phân công, 15 giảng viên sẵn có, cùng sai mã Preview, thiếu liên kết, rollback và chạy lại. Các bước cài đặt trên Windows và dữ liệu thật cần được kiểm tra tại máy đang giữ nguồn.

Maven 54/54, frontend 14/14, production build và REST P1 20/20. V23 nâng cấp từ V22 và được Flyway xác minh trên cả Normal QA và Demo QA. Camunda đã xử lý Lớp, CLB và nhóm nghiên cứu qua P1–P4, gồm đổi phòng P2/P3, trả phòng, gia hạn, sự cố, lịch nhiều phiên và kiểm tra đệm 15 phút. Email được kiểm tra qua OUTBOX và máy SMTP cục bộ. Kiểm kê, ảnh và ba hồ sơ minh họa được kiểm tra bằng dữ liệu tổng hợp.

Ảnh Chromium dùng danh mục và hồ sơ giả lập. Tập địa điểm QA có thêm các phòng cục bộ dành cho hồi quy.

- [Dashboard PĐT desktop](../images/final-release/equipment-desktop.webp) và [mobile](../images/final-release/equipment-mobile.webp)
- [Chi tiết, số lượng thực tế và lịch sử kiểm kê](../images/final-release/equipment-detail.webp)
- [Biểu mẫu nhóm nghiên cứu](../images/final-release/research-form.webp), [địa điểm học thuật đã chọn](../images/final-release/research-room.webp) và [popup xét duyệt PĐT](../images/final-release/research-approval.webp)
