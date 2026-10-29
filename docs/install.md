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
3. You should see sample shortcuts such as `/ack`, `/triage`, `/resolve`, `/sig`, and `/ocr`.

If the menu does not appear:

- Check that the extension is **Enabled** in `chrome://extensions` and in the toolbar popup.
- Reload the tab after installing or updating.
- Make sure you are typing in a normal text field (not a locked or custom widget that blocks content scripts).

## Updating

1. Pull the latest changes from this repo.
2. Open `chrome://extensions`.
3. Click the **reload** button on PVHMC Slash Commands.
4. Refresh open tabs so content scripts pick up the new build.

Your saved shortcuts live in Chrome storage and survive updates.

## Uninstall

On `chrome://extensions`, click **Remove** next to PVHMC Slash Commands. That deletes the extension; exported JSON backups are unaffected.

## Need help?

Email [Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org).
