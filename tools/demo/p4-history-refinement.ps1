[CmdletBinding()]
param(
    [ValidateSet('Preview','Apply','Verify')][string]$Action = 'Preview',
    [string]$BackupPath,
    [string]$PhotoPath,
    [ValidateLength(1,500)][string]$PhotoSource,
    [switch]$Qa
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$project = if ($Qa) { 'studenthub-p3a-qa-1' } else { 'studenthub-p1' }
$database = if ($Qa) { 'studenthub_p3a_qa' } else { 'studenthub' }
if ($Action -eq 'Apply' -and (!$BackupPath -or !(Test-Path -LiteralPath $BackupPath -PathType Leaf) -or
    (Get-Item -LiteralPath $BackupPath).Length -le 0)) {
    throw 'Cần đường dẫn tới bản sao lưu đã kiểm tra.'
}
if ([bool]$PhotoPath -ne [bool]$PhotoSource) { throw 'Nhập cả đường dẫn và nguồn ảnh được phép sử dụng.' }
$photo = ''
$media = ''
if ($PhotoPath) {
    $file = Get-Item -LiteralPath $PhotoPath
    if ($file.Length -gt 5MB) { throw 'Ảnh phải nhỏ hơn hoặc bằng 5 MB.' }
    $media = switch ($file.Extension.ToLowerInvariant()) {
        '.jpg'  { 'image/jpeg' }
        '.jpeg' { 'image/jpeg' }
        '.png'  { 'image/png' }
        default { throw 'Chọn tệp PNG hoặc JPEG.' }
    }
    $photo = [Convert]::ToBase64String([IO.File]::ReadAllBytes($file.FullName))
}
$compose = @('compose','-p',$project,'--project-directory',$root,'-f',(Join-Path $root 'compose.yaml'))
if ($Qa) { $compose += @('-f',(Join-Path $root 'tools/demo/compose/compose.p3a-qa.yaml')) }
$config = & docker @compose config --format json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $config.name -ne $project -or $config.services.postgres.environment.POSTGRES_DB -ne $database) {
    throw 'Project hoặc database khác mục tiêu.'
}
$apply = if ($Action -eq 'Apply') { 'on' } else { 'off' }
$verify = if ($Action -eq 'Verify') { 'on' } else { 'off' }
$OutputEncoding = [Text.UTF8Encoding]::new($false)
$script = "\set photo '$photo'" + [Environment]::NewLine + (Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'sql/p4-history-refinement.sql'))
$script | & docker @compose exec -T -e PGCLIENTENCODING=UTF8 postgres psql -X -U studenthub -d $database -v ON_ERROR_STOP=1 `
    -v "expected_database=$database" -v "apply=$apply" -v "verify=$verify" -v "photo_source=$PhotoSource" -v "photo_type=$media"
if ($LASTEXITCODE -ne 0) { throw 'Đối chiếu hồ sơ mẫu hoặc ảnh thất bại. Giao dịch chưa được lưu.' }
