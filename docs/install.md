# Install

PVHMC Slash Commands is an **unpacked** Chrome extension. You load the `extension/` folder directly — there is no store listing.

## Requirements

- Google Chrome 114 or newer (Edge and other Chromium browsers usually work the same way)
- Permission to enable Developer mode on your machine

## Steps

1. Clone or download this repository.
2. In Chrome, open **`chrome://extensions`**.
3. Enable **Developer mode** (toggle in the top-right).
4. Click **Load unpacked**.
5. Select the **`extension/`** directory (the one that contains `manifest.json`).
6. Confirm **PVHMC Slash Commands** appears in the list and is enabled.
7. Click the puzzle-piece icon in the toolbar → pin **PVHMC Slash Commands**.

## First run

1. Open any webpage with a text box (or a Remedyforce ticket).
2. Click into the field and type `/`.
3. You should see seeded shortcuts such as `/hg`, `/prapi`, `/sd`, `/apr`, and `/ocr`.

If the menu does not appear:

- Check that the extension is **Enabled** in `chrome://extensions` and in the toolbar popup.
- Reload the tab after installing or updating.
- Make sure you are typing in a normal text field (not a locked or custom widget that blocks content scripts).

## Updating

### From the Options page (recommended)

1. Open **Manage commands** → Options.
2. If a newer GitHub build exists, an **Update available** banner appears (or click **Check for updates** / **Update now**).
3. Download the zip, overwrite your existing load-unpacked `extension/` folder **in place** (same path).
4. On `chrome://extensions`, click **Reload**.

Your shortcut list lives in Chrome storage and is **not** replaced by an update.

If the GitHub repo is **private**, add a read-only personal access token under Options → Settings → GitHub updates.

### Manual

1. Pull or download the latest repo files.
2. Replace the contents of your load-unpacked `extension/` folder.
3. Reload the extension on `chrome://extensions`.

## Uninstall

On `chrome://extensions`, click **Remove** next to PVHMC Slash Commands. That deletes the extension; exported JSON backups are unaffected.

## Need help?

Email [Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org).
