#Requires -Version 5.1
param(
  [Parameter(Mandatory = $true)]
  [string] $ExtensionId,

  [string] $ShareRoot = "\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands",

  [string] $HostName = "com.pvhmc.slash.ahk"
)

$ErrorActionPreference = "Stop"

$ExtensionId = $ExtensionId.Trim()
if ($ExtensionId -notmatch '^[a-p]{32}$') {
  Write-Warning "Extension ID usually looks like 32 chars a-p from chrome://extensions. Continuing anyway."
}

$destDir = Join-Path $env:LOCALAPPDATA "PVHMC-Slash-Commands\native-host"
New-Item -ItemType Directory -Force -Path $destDir | Out-Null

$srcDir = $PSScriptRoot
Copy-Item -LiteralPath (Join-Path $srcDir "host.ps1") -Destination (Join-Path $destDir "host.ps1") -Force

# Launcher cmd so Chrome executes a stable path (not powershell.exe with complex args only).
$launcher = Join-Path $destDir "host.cmd"
@"
@echo off
REM Chrome Native Messaging entry — do not move without reinstalling the host.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0host.ps1"
"@ | Set-Content -LiteralPath $launcher -Encoding ASCII

@{
  shareRoot = $ShareRoot.TrimEnd("\")
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $destDir "config.json") -Encoding UTF8

$manifestPath = Join-Path $destDir "$HostName.json"
$manifest = @{
  name = $HostName
  description = "PVHMC Slash Commands — launch AHK/UIA desk macros"
  path = $launcher
  type = "stdio"
  allowed_origins = @("chrome-extension://$ExtensionId/")
}
$manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

$regPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
New-Item -Path $regPath -Force | Out-Null
Set-ItemProperty -Path $regPath -Name "(default)" -Value $manifestPath

Write-Host "Installed Native Messaging host '$HostName'"
Write-Host "  Manifest: $manifestPath"
Write-Host "  Share:    $ShareRoot"
Write-Host "  Extension chrome-extension://$ExtensionId/"
Write-Host ""
Write-Host "Next: fully quit Chrome, reopen with the team shortcut, then we can wire Alt+L/T to connectNative."
