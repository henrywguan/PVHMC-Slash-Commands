# Install

PVHMC Slash Commands is an **unpacked** Chrome extension. You load the `extension/` folder directly — there is no Chrome Web Store listing.

## Requirements

- Google Chrome 114 or newer (Edge and other Chromium browsers usually work the same way)
- Permission to enable Developer mode on your machine

## Steps

1. Clone or download this repository (or copy the `extension/` folder from your team’s shared/server location).
2. In Chrome, open **`chrome://extensions`**.
3. Enable **Developer mode** (toggle in the top-right).
4. Click **Load unpacked**.
5. Select the **`extension/`** directory (the one that contains `manifest.json`).
6. Confirm **PVHMC Slash Commands** appears in the list and is enabled.
7. Click the puzzle-piece icon in the toolbar → pin **PVHMC Slash Commands**.

## First run

1. Open any webpage with a text box (or a Remedyforce ticket).
2. Click into the field and type `/`.
3. You should see seeded shortcuts such as `/hg`, `/prapi`, `/sd`, `/apr`, and the built-in `/ocr`.

If the menu does not appear:

- Check that the extension is **Enabled** in `chrome://extensions` and in the toolbar popup.
- Reload the tab after installing or updating.
- Make sure you are typing in a normal text field (not a locked or custom widget that blocks content scripts).

## Updating

There is no in-extension “Update now” or GitHub token. The intended model for Service Desk:

1. Keep the latest `extension/` folder on the shared drive.
2. Everyone launches Chrome with a shortcut that uses `--load-extension` pointing at that folder.
3. After you publish new files to the share, teammates fully quit Chrome and reopen from that shortcut.

**Team walkthrough (recommended):** [team-chrome-shortcut.md](team-chrome-shortcut.md)

Your personal shortcut list lives in Chrome storage (`chrome.storage.local`) and is **not** replaced by an update. Sample seed data only fills an empty library.

## Permissions (what Chrome asks for)

| Permission | Why |
|------------|-----|
| `storage` | Save shortcuts and settings on this browser |
| `activeTab` | OCR region capture / messaging the current tab |
| `clipboardRead` | `{{clipboard}}` form fields and OCR from Win+Shift+S snips |
| `scripting` | Inject OCR UI into the page (bypasses site CSP) |
| `offscreen` | Silent on-device OCR host (starts only when you use OCR; no visible engine window) |
| `tabs` | Close leftover OCR engine windows if Chrome session-restored an older build (engine.html also self-closes) |
| `alarms` | Durable cleanup if the service worker sleeps during dismiss |
| Host access | Slash menu and OCR on Remedyforce and other sites |

Everything stays on-device. OCR never calls a remote service.

## Uninstall

On `chrome://extensions`, click **Remove** next to PVHMC Slash Commands. That deletes the extension; exported JSON backups are unaffected.

## Need help?

Email [Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org).

More: [User guide](guide.md) · [Form fields](form-fields.md) · [Team Chrome shortcut](team-chrome-shortcut.md)
