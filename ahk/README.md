# AHK scripts (UIA v2)

Drop AutoHotkey **v2** scripts and the **UIA v2** library here on the share:

```text
\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands\ahk\
```

## Expected layout

```text
ahk\
  README.md                 (this file)
  bridge-entry.ahk          (CLI entry — started by native-host)
  Imprivata-v3.ahk          (your script)
  LOAHotkeys.ahk            (your script)
  Lib\
    UIA.ahk                 (UIA v2 — and any supporting files)
    …
```

AutoHotkey resolves `#Include <UIA>` from a `Lib` folder next to the script or in a standard Lib path. Keeping `Lib\` beside these scripts on the share is the simplest for Service Desk PCs.

## bridge-entry.ahk

The native host runs:

```text
AutoHotkey64.exe "\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands\ahk\bridge-entry.ahk" <action>
```

Actions:

- `imprivata-locate`
- `imprivata-suspend`
- `imprivata-activate`
- `loa-process`
- `loa-validate`

Wire those names to your existing hotkey handlers / functions inside `Imprivata-v3.ahk` and `LOAHotkeys.ahk` (see the stub `bridge-entry.ahk`).

## Local testing (without Chrome)

```text
"C:\Program Files\AutoHotkey\v2\AutoHotkey64.exe" "\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands\ahk\bridge-entry.ahk" loa-validate
```

## Notes

- Keep MsgBox / tray tips in AHK for v1 of the bridge; the extension only starts the script.
- Prefer **AHK v2** to match UIA v2.
- Do not commit proprietary UIA binaries you aren’t allowed to redistribute; place them on the share even if git only has placeholders.
