#Requires -Version 5.1
<#
.SYNOPSIS
  Chrome Native Messaging host for PVHMC Slash Commands.
  Reads one length-prefixed JSON message, starts AHK bridge-entry.ahk, replies JSON.
#>
$ErrorActionPreference = "Stop"

function Read-NativeMessage {
  $stdin = [Console]::OpenStandardInput()
  $lenBytes = New-Object byte[] 4
  $read = $stdin.Read($lenBytes, 0, 4)
  if ($read -lt 4) { return $null }
  $len = [BitConverter]::ToInt32($lenBytes, 0)
  if ($len -le 0 -or $len -gt 1024 * 1024) {
    throw "Invalid native message length: $len"
  }
  $buf = New-Object byte[] $len
  $offset = 0
  while ($offset -lt $len) {
    $n = $stdin.Read($buf, $offset, $len - $offset)
    if ($n -le 0) { throw "Unexpected EOF reading native message body" }
    $offset += $n
  }
  $json = [Text.Encoding]::UTF8.GetString($buf)
  return $json | ConvertFrom-Json
}

function Write-NativeMessage($obj) {
  $json = ($obj | ConvertTo-Json -Compress -Depth 6)
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $stdout = [Console]::OpenStandardOutput()
  $lenBytes = [BitConverter]::GetBytes([int]$bytes.Length)
  $stdout.Write($lenBytes, 0, 4)
  $stdout.Write($bytes, 0, $bytes.Length)
  $stdout.Flush()
}

function Get-ShareRoot {
  if ($env:PVHMC_SLASH_ROOT -and (Test-Path -LiteralPath $env:PVHMC_SLASH_ROOT)) {
    return $env:PVHMC_SLASH_ROOT.TrimEnd("\")
  }
  $cfgPath = Join-Path $PSScriptRoot "config.json"
  if (Test-Path -LiteralPath $cfgPath) {
    $cfg = Get-Content -LiteralPath $cfgPath -Raw | ConvertFrom-Json
    if ($cfg.shareRoot) { return [string]$cfg.shareRoot.TrimEnd("\") }
  }
  return "\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands"
}

function Find-AutoHotkey {
  $candidates = @(
    "${env:ProgramFiles}\AutoHotkey\v2\AutoHotkey64.exe",
    "${env:ProgramFiles}\AutoHotkey\AutoHotkey64.exe",
    "${env:LocalAppData}\Programs\AutoHotkey\v2\AutoHotkey64.exe"
  )
  foreach ($p in $candidates) {
    if (Test-Path -LiteralPath $p) { return $p }
  }
  $cmd = Get-Command "AutoHotkey64.exe" -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

$Allowed = @(
  "imprivata-locate",
  "imprivata-suspend",
  "imprivata-activate",
  "loa-process",
  "loa-validate"
)

try {
  $msg = Read-NativeMessage
  if (-not $msg) {
    Write-NativeMessage @{ ok = $false; error = "Empty native message" }
    exit 0
  }

  $action = [string]$msg.action
  if (-not $action -or $Allowed -notcontains $action) {
    Write-NativeMessage @{ ok = $false; error = "Unknown action"; action = $action }
    exit 0
  }

  $ahk = Find-AutoHotkey
  if (-not $ahk) {
    Write-NativeMessage @{
      ok = $false
      action = $action
      error = "AutoHotkey v2 (AutoHotkey64.exe) not found. Install AHK v2 on this PC."
    }
    exit 0
  }

  $root = Get-ShareRoot
  $entry = Join-Path $root "ahk\bridge-entry.ahk"
  if (-not (Test-Path -LiteralPath $entry)) {
    Write-NativeMessage @{
      ok = $false
      action = $action
      error = "Missing bridge-entry.ahk at $entry"
    }
    exit 0
  }

  # Start AHK and return immediately — UIA flow is interactive.
  # Quote the script path (share path contains spaces: "Service Desk").
  $ahkArgs = "`"$entry`" $action"
  Start-Process -FilePath $ahk -ArgumentList $ahkArgs -WindowStyle Normal | Out-Null

  Write-NativeMessage @{
    ok = $true
    action = $action
    started = $true
  }
}
catch {
  try {
    Write-NativeMessage @{ ok = $false; error = $_.Exception.Message }
  }
  catch {
    # stdout may be gone
  }
  exit 1
}
