[CmdletBinding()]
param(
    [ValidateSet('Preview','Apply','Verify')]
    [string]$Action = 'Preview',
    [ValidatePattern('^[a-z0-9][a-z0-9_-]{0,59}$')]
    [string]$Project,
    [string]$BackupPath,
    [switch]$Qa
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if (!$Project) { $Project = if ($Qa) { 'studenthub-p3a-qa-1' } else { 'studenthub-p1' } }
$database = if ($Qa) { 'studenthub_p3a_qa' } else { 'studenthub' }
if ($Qa -and $Project -notmatch '^studenthub-p3a-qa-[a-z0-9]+$') { throw 'Chọn project P3A QA riêng.' }
if ($Action -eq 'Apply' -and (!$BackupPath -or !(Test-Path -LiteralPath $BackupPath -PathType Leaf) -or
    (Get-Item -LiteralPath $BackupPath).Length -le 0)) {
    throw 'Cần -BackupPath trỏ đến bản sao lưu đã kiểm tra trước khi nhập.'
}
$compose = @('compose','--project-name',$Project,'--project-directory',$root,'-f',(Join-Path $root 'compose.yaml'))
if ($Qa) { $compose += @('-f',(Join-Path $root 'tools/demo/compose/compose.p3a-qa.yaml')) }
$OutputEncoding = [Text.UTF8Encoding]::new($false)

function Invoke-HistoryCompose {
    & docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose lỗi ($LASTEXITCODE) ở project $Project." }
}

$config = Invoke-HistoryCompose config --format json | ConvertFrom-Json
if ($config.name -ne $Project -or $config.services.postgres.environment.POSTGRES_DB -ne $database) {
    throw 'Project hoặc database thực tế khác mục tiêu. Dừng nhập.'
}
$backend = Invoke-HistoryCompose ps -q backend
if (!$backend) { throw 'Cần backend đang chạy sau khi áp dụng Flyway V20.' }
$quick = & docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $backend |
    Where-Object { $_ -match '^QUICK_DEMO_ENABLED=(true|on|yes|1)$' }
if ($LASTEXITCODE -ne 0 -or $quick) { throw 'Chỉ chạy công cụ trên môi trường Normal Mode.' }
Write-Host "Mục tiêu: $Project / $database · $Action"

$psql = @('exec','-T','postgres','psql','-X','-U','studenthub','-d',$database,'-v','ON_ERROR_STOP=1')
if ($Action -eq 'Verify') {
    $verify = @'
select b.code,b.illustration_key,p.status,c.completed_at,
       (select count(*) from booking_approvals d where d.request_id=b.id) approvals,
       (select count(*) from room_use_return_photos f where f.session_id=p.session_id) photos,
       p.process_key is null and h.process_key is null and w.process_key is null no_live_process,
       not exists(select from email_outbox e where e.request_id=b.id) no_outbox,
       not exists(select from notifications n where n.request_id=b.id) no_notifications
from booking_requests b join booking_sessions s on s.request_id=b.id
join room_use_sessions p on p.session_id=s.id
join booking_handovers h on h.session_id=p.handover_id
join booking_request_completions c on c.request_id=b.id
left join room_return_workflows w on w.session_id=p.session_id
where b.illustration_key like 'studenthub-p4-illustration-v1-%'
order by b.code;
'@
    $verify | & docker @compose @psql
} else {
    $flag = if ($Action -eq 'Apply') { 'on' } else { 'off' }
    $photo = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'p4-illustration-evidence.png')))
    $source = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'sql/p4-history.sql')
    $psql += @('-v',"expected_database=$database",'-v',"apply=$flag",'-v',"photo=$photo")
    $source | & docker @compose @psql
}
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL báo lỗi. Rà soát thông báo trên và kiểm tra dữ liệu trước khi chạy lại.' }
