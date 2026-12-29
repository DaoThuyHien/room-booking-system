param(
    [Parameter(Mandatory)][ValidateSet('Activate','Lock','Status','ResetPassword')][string]$Mode,
    [Parameter(Mandatory)][string]$Identity,
    [switch]$LocalDefault
)

$ErrorActionPreference = 'Stop'
$credentialChange = $Mode -in @('Activate','ResetPassword')
if ($LocalDefault -and !$credentialChange) { throw 'LocalDefault chỉ dùng với Activate hoặc ResetPassword.' }

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Push-Location $root
try {
    $command = @('exec','-T','backend','java',
        '-Dloader.main=vn.edu.uet.booking.DirectoryActivationTool','-cp','/app/app.jar',
        'org.springframework.boot.loader.launch.PropertiesLauncher',$Mode,$Identity.Trim())
    if ($LocalDefault) {
        & docker compose -p studenthub-p1 @command '--local-default'
    } elseif ($credentialChange) {
        $secret = Read-Host 'Mật khẩu mới (ngẫu nhiên, 20–72 ký tự ASCII)' -AsSecureString
        $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
        try {
            [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) | & docker compose -p studenthub-p1 @command
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
            $secret.Dispose()
        }
    } else {
        & docker compose -p studenthub-p1 @command
    }
    if ($LASTEXITCODE -ne 0) { throw "Thao tác tài khoản thất bại ($LASTEXITCODE)." }
} finally {
    Pop-Location
}
