# Native Messaging host (sketch)

Launches AutoHotkey bridge scripts on the Helpdesk share when the Chrome extension sends an action.

## One-time install (each Service Desk PC)

In PowerShell:

```powershell
cd "\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands\native-host"
Set-ExecutionPolicy -Scope Process Bypass
.\install-host.ps1 -ExtensionId "PASTE_ID_FROM_chrome_extensions"
```

Optional: set the share root explicitly (default matches the path above):

```powershell
.\install-host.ps1 -ExtensionId "...." -ShareRoot "\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands"
```

This copies the host into `%LOCALAPPDATA%\PVHMC-Slash-Commands\native-host\` and registers:

`HKCU\Software\Google\Chrome\NativeMessagingHosts\com.pvhmc.slash.ahk`

Then fully quit Chrome and reopen with the team extension shortcut.

## Test the host without Chrome

```powershell
cd $env:LOCALAPPDATA\PVHMC-Slash-Commands\native-host
# Manual JSON smoke test helpers are not required for the sketch —
# use bridge-entry.ahk directly first (see ahk\README.md).
```

## Uninstall

```powershell
.\uninstall-host.ps1
```

## Files

| File | Role |
|------|------|
| `host.ps1` | Reads Chrome NM stdin, starts AHK with an allow-listed action |
| `com.pvhmc.slash.ahk.json` | Template; install script writes a localized copy |
| `install-host.ps1` | Copy + registry |
| `uninstall-host.ps1` | Remove registry + local copy |

See [docs/ahk-bridge.md](../docs/ahk-bridge.md) for the full design.
