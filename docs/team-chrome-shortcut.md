# Service Desk Chrome shortcut

Use one desktop shortcut so everyone loads PVHMC Slash Commands from the shared drive. When the shared copy is updated, the team picks up the new files the next time they quit Chrome and reopen from that shortcut — no one needs to reinstall or click “update” themselves.

For AHK/UIA macros on the same share, see [ahk-bridge.md](ahk-bridge.md). Canonical share folder (with spaces):

```text
\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands\
```

Keep `--load-extension=` pointed at that tree’s `extension\` folder once you standardize on this path.

## Shortcut target

Create a Chrome shortcut with this **exact** Target:

```text
"C:\Program Files\Google\Chrome\Application\chrome.exe" --load-extension="\\pvhmc\shares\helpdesk\servicedesk\pvhmc-slash-commands\extension"
```

That path must keep pointing at the folder that contains `manifest.json`.

## Create the shortcut (once per PC)

1. Right-click the desktop → **New** → **Shortcut**.
2. Paste the Target line above → **Next**.
3. Name it something clear, for example **PVHMC Chrome (Slash Commands)** → **Finish**.
4. (Optional) Right-click the new shortcut → **Properties** → change the icon to Chrome’s if you want.
5. Pin it to the taskbar or Start menu if helpful.
6. Open Chrome **from this shortcut** (not the normal Chrome icon).

First launch: if Chrome asks about Developer mode / unpacked extensions, allow it. Pin **PVHMC Slash Commands** from the puzzle-piece menu.

If Chrome is installed under `Program Files (x86)`, use:

```text
"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" --load-extension="\\pvhmc\shares\helpdesk\servicedesk\pvhmc-slash-commands\extension"
```

## How updates work for the team

| Who | What they do |
|-----|----------------|
| **You (maintainer)** | Copy the latest `extension` folder onto `\\pvhmc\shares\helpdesk\servicedesk\pvhmc-slash-commands\` |
| **Everyone else** | Fully quit Chrome, then open it again with the **PVHMC Chrome** shortcut |

They do **not** need to load unpacked again, download a new installer, or change settings. The shortcut always points at the shared folder, so Chrome reads whatever version is there on launch.

**Tip:** Ask people to fully exit Chrome (check the system tray) before relaunching, so the new files load cleanly.

Personal shortcut libraries stay in each person’s Chrome storage and are **not** wiped when the shared extension files change.

## Quick checks

- Slash menu appears after typing `/` in a ticket field.
- Toolbar popup shows **Manage commands** and OCR options.
- If something looks old after you publish an update: quit Chrome completely → reopen via the shared shortcut.

## Need help?

[Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org)
