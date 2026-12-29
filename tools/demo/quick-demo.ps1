[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Start','Stop')]
    [string]$Action,
    [switch]$UseBuiltImages
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$empty = New-TemporaryFile
$compose = @('compose','--env-file',$empty.FullName,'--project-name','studenthub-quick-demo',
    '-f',(Join-Path $root 'compose.yaml'),'-f',(Join-Path $root 'tools/demo/compose/compose.quick-demo.yaml'))
$OutputEncoding = [Text.UTF8Encoding]::new($false)
function Invoke-DemoCompose {
    & docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw "Compose Demo lỗi ($LASTEXITCODE). Kiểm tra project studenthub-quick-demo." }
}
function Invoke-DemoSql([string]$query) {
    $query | & docker @compose exec -T postgres psql -XqAt -U studenthub -d studenthub_quick_demo -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Lỗi PostgreSQL Demo.' }
}
try {
    $config = Invoke-DemoCompose config --format json | ConvertFrom-Json
    if ($config.name -ne 'studenthub-quick-demo' -or
        $config.volumes.postgres_data.name -ne 'studenthub-quick-demo_postgres_data' -or
        $config.volumes.camunda_data.name -ne 'studenthub-quick-demo_camunda_data' -or
        $config.services.postgres.environment.POSTGRES_DB -ne 'studenthub_quick_demo' -or
        $config.services.backend.environment.EMAIL_MODE -ne 'OUTBOX') {
        throw 'Project, database, volume hoặc email Demo chưa được cô lập.'
    }
    if ($Action -eq 'Stop') {
        Invoke-DemoCompose stop
        Write-Host 'Đã dừng Demo và giữ hai volume.'
        return
    }
    if (!$UseBuiltImages) { Invoke-DemoCompose build backend frontend }
    Invoke-DemoCompose up -d --no-build postgres camunda backend
    $ready = $false
    for ($i=0; $i -lt 60; $i++) {
        try {
            $health = Invoke-RestMethod 'http://localhost:18303/actuator/health' -TimeoutSec 3
            if ($health.status -eq 'UP') { $ready = $true; break }
        } catch {}
        Start-Sleep -Seconds 2
    }
    if (!$ready) { throw 'API Demo chưa sẵn sàng. Xem log backend, Camunda và PostgreSQL của Demo.' }
    if ((Invoke-DemoSql 'select count(*) from rooms') -eq '0') {
        Invoke-DemoSql (Get-Content -Raw -Encoding UTF8 (Join-Path $root 'tests/fixtures/p1_fixture.sql')) | Out-Null
    }
    if ((Invoke-DemoSql 'select count(*) from academic_students') -eq '0') {
        Invoke-DemoSql (Get-Content -Raw -Encoding UTF8 (Join-Path $root 'tests/fixtures/representative_fixture.sql')) | Out-Null
    }
    Invoke-DemoCompose up -d --no-build --no-deps --force-recreate frontend
    for ($i=0; $i -lt 15; $i++) {
        try {
            $page = Invoke-WebRequest -UseBasicParsing 'http://localhost:15303/' -TimeoutSec 3
            if ($page.StatusCode -eq 200) {
                Write-Host 'Demo sẵn sàng tại http://localhost:15303. Hãy dùng năm tài khoản demo.'
                return
            }
        } catch {}
        Start-Sleep -Seconds 2
    }
    throw 'Frontend Demo chưa trả HTTP 200. Xem log frontend.'
} finally {
    Remove-Item -LiteralPath $empty.FullName
}
