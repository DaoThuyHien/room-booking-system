[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Start', 'Seed', 'Stop')]
    [string]$Action,
    [ValidatePattern('^[a-z0-9]{1,12}$')]
    [string]$Instance = '1',
    [ValidateRange(1024, 65535)]
    [int]$WebPort = 15203,
    [ValidateRange(1024, 65535)]
    [int]$ApiPort = 18203,
    [switch]$UseBuiltImages
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$project = "studenthub-p3a-qa-$Instance"
if ($WebPort -eq $ApiPort -or $WebPort -in 5173, 8080, 5432, 26500, 9600 -or
    $ApiPort -in 5173, 8080, 5432, 26500, 9600) {
    throw 'Chọn hai cổng QA riêng, khác các cổng của website chính.'
}
$emptyEnv = New-TemporaryFile
$oldWeb = $env:P3A_QA_WEB_PORT
$oldApi = $env:P3A_QA_API_PORT
$oldOffset = $env:P3A_QA_CLOCK_OFFSET_SECONDS
$env:P3A_QA_WEB_PORT = "$WebPort"
$env:P3A_QA_API_PORT = "$ApiPort"
$env:P3A_QA_CLOCK_OFFSET_SECONDS = '0'
$compose = @('compose', '--env-file', $emptyEnv.FullName, '--project-name', $project,
    '-f', (Join-Path $root 'compose.yaml'), '-f', (Join-Path $root 'tools/demo/compose/compose.p3a-qa.yaml'))
$api = "http://localhost:$ApiPort"
$web = "http://localhost:$WebPort"
$OutputEncoding = [Text.UTF8Encoding]::new($false)

function Invoke-QaCompose {
    & docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose QA lỗi ($LASTEXITCODE). Xem log project $project." }
}

function Invoke-QaSql([string]$Sql, [string[]]$Variables = @()) {
    $Sql | & docker @compose exec -T postgres psql -X -qAt -U studenthub -d studenthub_p3a_qa -v ON_ERROR_STOP=1 @Variables
    if ($LASTEXITCODE -ne 0) { throw "SQL QA lỗi ($LASTEXITCODE). Kiểm tra PostgreSQL project $project." }
}

function Wait-QaHealth {
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        try {
            $response = Invoke-RestMethod "$api/actuator/health" -TimeoutSec 3
            if ($response.status -eq 'UP') { return }
        } catch {}
        Start-Sleep -Seconds 2
    }
    throw "Backend QA chưa UP. Kiểm tra docker compose logs của project $project."
}

function Confirm-QaPort([string]$Service, [int]$ContainerPort, [int]$HostPort) {
    $published = Invoke-QaCompose port $Service $ContainerPort
    if ($published -ne "127.0.0.1:$HostPort") {
        throw "Cổng $Service không khớp project $project. Dùng cùng cổng đã chọn lúc Start."
    }
}

function Wait-QaWeb {
    for ($attempt = 0; $attempt -lt 15; $attempt++) {
        try {
            $page = Invoke-WebRequest -UseBasicParsing "$web/" -TimeoutSec 3
            if ($page.StatusCode -eq 200) { return }
        } catch {}
        Start-Sleep -Seconds 2
    }
    throw 'Frontend QA chưa sẵn sàng. Kiểm tra log frontend của project QA.'
}

function Invoke-QaJson([string]$Path, [string]$Token, $Body = $null) {
    $parameters = @{ Uri = "$api/api$Path"; TimeoutSec = 12 }
    if ($Token) { $parameters.Headers = @{ Authorization = "Bearer $Token" } }
    if ($null -ne $Body) {
        $parameters.Method = 'Post'
        $parameters.ContentType = 'application/json; charset=utf-8'
        $parameters.Body = $Body | ConvertTo-Json -Depth 8 -Compress
    }
    Invoke-RestMethod @parameters
}

try {
    $config = Invoke-QaCompose config --format json | ConvertFrom-Json
    if ($config.name -ne $project -or $config.services.backend.environment.EMAIL_MODE -ne 'OUTBOX' -or
        $config.services.postgres.environment.POSTGRES_DB -ne 'studenthub_p3a_qa' -or
        $config.volumes.postgres_data.name -ne "${project}_postgres_data" -or
        $config.volumes.camunda_data.name -ne "${project}_camunda_data") {
        throw 'Cấu hình Compose chưa cô lập đúng project, database, volume và OUTBOX.'
    }
    if ($Action -eq 'Stop') {
        Invoke-QaCompose stop
        Write-Host "Đã dừng $project và giữ hai volume QA."
        return
    }

    $container = Invoke-QaCompose ps -aq backend
    if ($container) {
        $saved = & docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $container |
            Where-Object { $_ -match '^P3A_QA_CLOCK_OFFSET_SECONDS=-?\d+$' }
        if ($LASTEXITCODE -ne 0 -or !$saved) { throw 'Không đọc được độ lệch giờ của backend QA hiện có.' }
        $env:P3A_QA_CLOCK_OFFSET_SECONDS = ($saved -split '=', 2)[1]
    } elseif ($Action -eq 'Start') {
        $local = [DateTimeOffset]::UtcNow.ToOffset([TimeSpan]::FromHours(7))
        if ($local.DayOfWeek -eq [DayOfWeek]::Sunday -or $local.Hour -lt 8 -or $local.Hour -ge 14) {
            $next = [DateTimeOffset]::new($local.Date.AddHours(9), $local.Offset)
            while ($next -lt $local -or $next.DayOfWeek -eq [DayOfWeek]::Sunday) { $next = $next.AddDays(1) }
            $env:P3A_QA_CLOCK_OFFSET_SECONDS = "$([long]($next - $local).TotalSeconds)"
        }
    }

    if ($Action -eq 'Start') {
        if (!$UseBuiltImages) { Invoke-QaCompose build backend frontend }
        Invoke-QaCompose up -d --no-build postgres camunda backend
        Confirm-QaPort backend 8080 $ApiPort
        Wait-QaHealth
        $versions = @(Invoke-QaSql 'select version from flyway_schema_history where success order by version::integer')
        if (($versions -join ',') -ne ((1..24) -join ',')) { throw 'QA phải có Flyway V1 đến V24 thành công.' }
        Invoke-QaCompose up -d --no-build --no-deps --force-recreate frontend
        Confirm-QaPort frontend 80 $WebPort
        Wait-QaWeb
        Write-Host "QA đang chạy tại $web. Flyway V1 đến V24 thành công. Tiếp tục với -Action Seed."
        return
    }

    if (!$container) { throw 'Chạy -Action Start trước khi tạo kịch bản.' }
    Confirm-QaPort backend 8080 $ApiPort
    Confirm-QaPort frontend 80 $WebPort
    Wait-QaHealth
    $demoPassword = 'Demo@123456'
    $student = Invoke-QaJson '/auth/login' '' @{ email = 'demo@vnu.edu.vn'; password = $demoPassword }
    $staff = Invoke-QaJson '/auth/login' '' @{ email = 'staff.demo@example.invalid'; password = $demoPassword }
    $policy = Invoke-QaJson '/time-policy' $student.token
    $qaNow = ([DateTimeOffset]$policy.serverTime).ToOffset([TimeSpan]::FromHours(7))
    if ($qaNow.DayOfWeek -eq [DayOfWeek]::Sunday -or $qaNow.Hour -lt 8 -or $qaNow.Hour -ge 14) {
        throw 'Đã ngoài khung tạo kịch bản. Dừng QA và dùng -Instance mới theo tài liệu để giữ lịch sử của lượt cũ.'
    }

    if ((Invoke-QaSql 'select count(*) from rooms') -eq '0') {
        Invoke-QaSql (Get-Content -Raw -Encoding UTF8 (Join-Path $root 'tests/fixtures/p1_fixture.sql')) | Out-Null
    }
    if ((Invoke-QaSql 'select count(*) from academic_students') -eq '0') {
        Invoke-QaSql (Get-Content -Raw -Encoding UTF8 (Join-Path $root 'tests/fixtures/representative_fixture.sql')) | Out-Null
    }
    $batch = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $seed = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'sql/p3a-qa-seed.sql')
    Invoke-QaSql $seed @('-v', "batch=$batch", '-v', "server_now=$($qaNow.ToString('o'))") | Out-Null

    $dayRows = Invoke-QaJson ("/handovers?date=" + $qaNow.ToString('yyyy-MM-dd')) $staff.token
    $rows = @($dayRows | Where-Object { $_.code -like "QA-$batch-*" })
    if ($rows.Count -ne 7) { throw 'Chưa tìm thấy đủ 7 lượt QA do worker P2 tiếp nhận.' }
    $inspection = @{ identityVerified = $true; roomEmpty = $true; roomSafe = $true; equipmentReady = $true;
        roomCondition = 'Phòng QA an toàn'; equipment = @(@{ name = 'Máy chiếu'; quantity = 1; condition = 'Tốt' }) }
    foreach ($row in $rows) {
        if ($row.code -match '-(USE|MINOR|AGREE|DECLINE|RETURN)$') {
            $body = @{ type = 'RECEIVE'; operationId = [guid]::NewGuid().ToString(); roomId = $row.actualRoomId;
                recipientCode = 'SV-DEMO-01'; inspection = $inspection }
            $received = Invoke-QaJson "/handovers/$($row.sessionId)/actions" $staff.token $body
            if ($received.status -ne 'IN_USE') { throw "Lượt $($row.code) chưa bắt đầu sử dụng." }
        }
    }

    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $ready = Invoke-QaSql "select count(*) from room_use_sessions p join booking_sessions s on s.id=p.session_id join booking_requests b on b.id=s.request_id where b.code like 'QA-$batch-%' and p.process_key is not null"
        if ($ready -eq '5') { break }
        Start-Sleep -Seconds 1
    }
    if ($ready -ne '5') { throw 'Camunda chưa gắn đủ 5 phiên P3. Xem log QA trước khi thao tác.' }
    Write-Host "Ngày QA $($qaNow.ToString('dd/MM/yyyy')), mã đợt $batch. READY còn khoảng 28 phút để nhận phòng."
    $rows | Sort-Object code | ForEach-Object {
        $end = ([DateTimeOffset]$_.endAt).ToOffset($qaNow.Offset).ToString('HH:mm')
        Write-Host "$($_.code) · $($_.actualRoom) · đến $end"
        Write-Host "  Sinh viên $web/requests/$($_.requestId)  |  Tác nghiệp $web/handovers/$($_.sessionId)"
    }
} finally {
    $env:P3A_QA_WEB_PORT = $oldWeb
    $env:P3A_QA_API_PORT = $oldApi
    $env:P3A_QA_CLOCK_OFFSET_SECONDS = $oldOffset
    Remove-Item $emptyEnv.FullName
}
