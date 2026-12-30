# Smoke-tests the Windows NSIS installer on a real Windows runner:
# silent install -> launch installed app -> verify app dirs/process -> silent uninstall.
[CmdletBinding()]
param(
    [string]$InstallerPath = "",
    [switch]$RequireSigned
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
if ([string]::IsNullOrWhiteSpace($InstallerPath)) {
    $nsisDir = Join-Path $repoRoot "src-tauri/target/release/bundle/nsis"
    $candidates = @(Get-ChildItem -Path (Join-Path $nsisDir "*.exe") -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending)
    if ($candidates.Count -eq 0) {
        throw "No NSIS installer found under $nsisDir. Build it with 'bun run tauri build --bundles nsis' first."
    }
    $InstallerPath = $candidates[0].FullName
}
$InstallerPath = (Resolve-Path -LiteralPath $InstallerPath).Path

Write-Host "Windows smoke test installer: $InstallerPath"

function Assert-Signed {
    param([string]$FilePath)
    $signature = Get-AuthenticodeSignature -FilePath $FilePath
    if ($signature.Status -ne "Valid") {
        throw "Signature check failed for ${FilePath}: status=$($signature.Status) message=$($signature.StatusMessage)"
    }
    Write-Host "Signature valid: $FilePath ($($signature.SignerCertificate.Subject))"
}

if ($RequireSigned) {
    Assert-Signed -FilePath $InstallerPath
}

$installDir = Join-Path $env:LOCALAPPDATA "Ellinify"
$appExe = Join-Path $installDir "ellinify-app.exe"
$uninstaller = Join-Path $installDir "uninstall.exe"
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Ellinify"
$appDataDir = Join-Path $env:APPDATA "Ellinify"
$cacheDir = Join-Path $env:LOCALAPPDATA "Ellinify\cache"
$logsDir = Join-Path $env:LOCALAPPDATA "Ellinify\logs"

function Wait-Until {
    param(
        [scriptblock]$Condition,
        [int]$TimeoutSeconds,
        [string]$FailureMessage
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (& $Condition) {
            return
        }
        Start-Sleep -Milliseconds 500
    }
    throw $FailureMessage
}

if (Test-Path -LiteralPath $installDir) {
    throw "Install directory already exists before the test: $installDir"
}

Write-Host "Running installer silently (/S)..."
$installProcess = Start-Process -FilePath $InstallerPath -ArgumentList "/S" -Wait -PassThru
if ($installProcess.ExitCode -ne 0) {
    throw "Installer exited with code $($installProcess.ExitCode)"
}

if (-not (Test-Path -LiteralPath $appExe)) {
    throw "Installed app binary missing: $appExe"
}
if (-not (Test-Path -LiteralPath $uninstaller)) {
    throw "Uninstaller missing: $uninstaller"
}
if (-not (Test-Path -LiteralPath $uninstallKey)) {
    throw "Uninstall registry key missing: $uninstallKey"
}
$installedInfo = Get-Item -LiteralPath $appExe
Write-Host "Installed $($installedInfo.Name) ($($installedInfo.Length) bytes); registry entry present."
if ($RequireSigned) {
    Assert-Signed -FilePath $appExe
}

Write-Host "Launching installed app..."
$appProcess = Start-Process -FilePath $appExe -PassThru
try {
    Start-Sleep -Seconds 8
    $appProcess.Refresh()
    if ($appProcess.HasExited) {
        throw "App exited early with code $($appProcess.ExitCode)"
    }

    $windowDeadline = (Get-Date).AddSeconds(12)
    while (-not $appProcess.HasExited -and $appProcess.MainWindowHandle -eq 0 -and (Get-Date) -lt $windowDeadline) {
        Start-Sleep -Milliseconds 500
        $appProcess.Refresh()
    }
    if ($appProcess.HasExited) {
        throw "App exited while waiting for its main window (code $($appProcess.ExitCode))"
    }

    foreach ($requiredDir in @($appDataDir, $cacheDir, $logsDir)) {
        if (-not (Test-Path -LiteralPath $requiredDir -PathType Container)) {
            throw "Expected app directory was not created: $requiredDir"
        }
    }

    if ($appProcess.MainWindowHandle -eq 0) {
        Write-Warning "Process stayed alive and app dirs exist, but no main window handle was observed (non-interactive runner?)."
    } else {
        Write-Host "App window: handle=$($appProcess.MainWindowHandle) title='$($appProcess.MainWindowTitle)'"
    }
    Write-Host "App directories present: $appDataDir, $cacheDir, $logsDir"
} finally {
    if (-not $appProcess.HasExited) {
        Stop-Process -Id $appProcess.Id -Force -ErrorAction SilentlyContinue
        Wait-Process -Id $appProcess.Id -Timeout 15 -ErrorAction SilentlyContinue
    }
}

Write-Host "Running uninstaller silently (/S)..."
Start-Process -FilePath $uninstaller -ArgumentList "/S" | Out-Null
Wait-Until -TimeoutSeconds 60 -FailureMessage "Uninstaller did not remove $appExe within 60s" -Condition {
    -not (Test-Path -LiteralPath $appExe)
}
Wait-Until -TimeoutSeconds 30 -FailureMessage "Uninstaller did not remove $uninstaller within 30s" -Condition {
    -not (Test-Path -LiteralPath $uninstaller)
}
Wait-Until -TimeoutSeconds 30 -FailureMessage "Uninstall registry key still present after uninstall: $uninstallKey" -Condition {
    -not (Test-Path -LiteralPath $uninstallKey)
}

Write-Host "Windows smoke test passed: install, launch, app data dirs, and uninstall OK."
