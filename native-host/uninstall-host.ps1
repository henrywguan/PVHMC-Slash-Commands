#Requires -Version 5.1
param(
  [string] $HostName = "com.pvhmc.slash.ahk"
)

$ErrorActionPreference = "Stop"

$regPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
if (Test-Path -LiteralPath $regPath) {
  Remove-Item -LiteralPath $regPath -Recurse -Force
  Write-Host "Removed registry key $regPath"
}
else {
  Write-Host "Registry key not found: $regPath"
}

$destDir = Join-Path $env:LOCALAPPDATA "PVHMC-Slash-Commands\native-host"
if (Test-Path -LiteralPath $destDir) {
  Remove-Item -LiteralPath $destDir -Recurse -Force
  Write-Host "Removed $destDir"
}

Write-Host "Uninstall complete."
