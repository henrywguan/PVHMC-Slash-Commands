# AHK + Native Messaging bridge (sketch)

Chrome DOM automation is unreliable for Imprivata filter dropdowns and Remedyforce multi-tab LOA tickets. Those macros return to **AutoHotkey v2 + UIA v2**, launched from the extension over **Chrome Native Messaging**.

Slash commands, Options, and OCR stay in the extension.

## Share layout

Canonical network root (as you’ll use it):

```text
\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands\
```

| Path on the share | Purpose |
|-------------------|---------|
| `extension\` | Existing unpacked Chrome extension (`manifest.json` here) |
| `ahk\` | AHK v2 scripts + UIA v2 library (you drop these here) |
| `ahk\Lib\` | UIA v2 library (`#Include <UIA>` resolves via AHK `Lib`) |
| `ahk\Imprivata-v3.ahk` | Locate / Suspend / Activate |
| `ahk\LOAHotkeys.ahk` | LOA process / validate |
| `ahk\bridge-entry.ahk` | Thin CLI entry the host launches with an action name |
| `native-host\` | Host script + installers (source of truth in git; copied local on each PC) |

> **Path note:** The current team Chrome shortcut docs use  
> `\\pvhmc\shares\helpdesk\servicedesk\pvhmc-slash-commands\extension`  
> (no spaces). Point **both** the `--load-extension=` shortcut and this AHK tree at the **same** share folder you actually maintain. Prefer one canonical path; quote it everywhere (spaces in `Service Desk`).

## Runtime architecture

```text
  Alt+L / Alt+T / slash builtins
            │
            ▼
   extension service worker
            │  chrome.runtime.connectNative("com.pvhmc.slash.ahk")
            ▼
   native-host (local PowerShell)
            │  Start-Process AutoHotkey64.exe
            ▼
   \\…\PVHMC-Slash-Commands\ahk\bridge-entry.ahk <action>
            │
            ▼
   Imprivata-v3.ahk / LOAHotkeys.ahk  (+ UIA v2)
```

Chrome **cannot** ship trusted keystrokes into Angular. AHK/UIA can. The host is only a launcher + JSON pipe.

## Message protocol (v1 sketch)

Extension → host (Chrome length-prefixed JSON):

```json
{
  "action": "imprivata-locate",
  "requestId": "optional-uuid"
}
```

Allowed `action` values:

| action | AHK target |
|--------|------------|
| `imprivata-locate` | Locate user (was Ctrl+Alt+L / Alt+L) |
| `imprivata-suspend` | Suspend |
| `imprivata-activate` | Activate |
| `loa-process` | Process LOA ticket |
| `loa-validate` | Validate only |

Host → extension:

```json
{ "ok": true, "action": "imprivata-locate" }
```

```json
{ "ok": false, "action": "loa-process", "error": "AutoHotkey not found" }
```

The host should return quickly after **starting** AHK (do not wait for the whole UIA flow unless we later add a completion pipe). Toasts/errors from AHK stay as MsgBox for v1, matching today’s scripts.

## Why the host is local

Chrome Native Messaging requires a **registry-registered** host manifest. Pointing that manifest at a UNC `.ps1` is fragile (execution policy, locking, offline). Sketch install model:

1. Scripts + UIA live on the **share** (one update for everyone).
2. `install-host.ps1` copies `host.ps1` + NM manifest into  
   `%LOCALAPPDATA%\PVHMC-Slash-Commands\native-host\`
3. HKCU Native Messaging key points at the **local** manifest.
4. Local host reads `PVHMC_SLASH_ROOT` (or a small `config.json`) defaulting to the share root, then runs AHK against `ahk\bridge-entry.ahk`.

One-time per PC; AHK script updates on the share need **no** reinstall.

## Stable extension ID (required)

`allowed_origins` in the NM manifest must list `chrome-extension://<id>/`.  
Unpacked extensions get an ID from path/key. For a shared `--load-extension=` path, add a fixed `"key"` to `extension/manifest.json` once so every desk PC shares the same ID, then put that ID into `native-host/com.pvhmc.slash.ahk.json`.

Until the key exists, `install-host.ps1` can accept `-ExtensionId` from `chrome://extensions`.

## Phased rollout

| Phase | What |
|-------|------|
| **0 – this sketch** | Share layout, host stubs, install script, docs. Chrome workflows unchanged. |
| **1 – wire bridge** | `nativeMessaging` permission; SW sends actions for Alt+L/I/A/T and slash builtins; keep DOM path as fallback flag. |
| **2 – AHK default** | Prefer native host when installed; toast “AHK bridge not installed” with link to docs. |
| **3 – trim DOM** | Remove or freeze Chrome Imprivata/LOA DOM automation once desks are on the bridge. |

## Desk PC prerequisites

- Windows
- [AutoHotkey v2](https://www.autohotkey.com/) (`AutoHotkey64.exe` on PATH or standard install dir)
- Chrome launched with the team `--load-extension=` shortcut
- One run of `native-host\install-host.ps1` (per user is enough — HKCU)
- Reachable share: `\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands`

## What you place on the share

1. Copy this repo’s `extension\`, `ahk\`, `native-host\` folders to the share root.
2. Put **UIA v2** into `ahk\Lib\` (so `#Include <UIA>` works).
3. Put your real `Imprivata-v3.ahk` and `LOAHotkeys.ahk` into `ahk\` (replace placeholders).
4. Adjust `ahk\bridge-entry.ahk` if your script entry points / function names differ.
5. On each PC: run `install-host.ps1`, confirm host name `com.pvhmc.slash.ahk`.

## Security / ops notes

- HKCU only — no machine-wide admin required for the sketch.
- Host only starts known actions (allow-list); never passes arbitrary script paths from the extension.
- Share ACLs should stay Helpdesk-only write; desks read + execute AHK.
- Native Messaging does not expose a web server; only this extension ID may connect.

## Related files in this repo

- [`ahk/README.md`](../ahk/README.md) — script folder contract  
- [`ahk/bridge-entry.ahk`](../ahk/bridge-entry.ahk) — CLI entry stub  
- [`native-host/README.md`](../native-host/README.md) — host install  
- [`native-host/host.ps1`](../native-host/host.ps1) — NM host stub  
- [`native-host/install-host.ps1`](../native-host/install-host.ps1) — per-PC registration  
