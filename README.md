# PVHMC Slash Commands

Type `/` in any text field → pick a shortcut → insert ticket-ready text.

Built for PVHMC’s Remedyforce / Salesforce workflows. Runs entirely in Chrome — no cloud API, no Chrome Web Store publish. Load it unpacked and you’re set.

<p align="center">
  <img src="extension/icons/icon128.png" alt="PVHMC Slash Commands" width="72" height="72" />
</p>

| | |
|---|---|
| **Author** | Henry Guan |
| **Contact** | [Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org) |
<<<<<<< HEAD
| **Version** | 0.3.3 (see `extension/manifest.json`) |
| **Distribution** | Internal only — **Load unpacked** (Developer mode). Not published to the Chrome Web Store. |
=======
| **Version** | 0.3.3 |
| **Chrome** | Manifest V3 · Chrome 114+ |
| **Distribution** | Internal — load unpacked only |
>>>>>>> origin/main

---

## Install in one minute

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and choose the `extension/` folder in this repo
4. Pin **PVHMC Slash Commands** from the puzzle-piece menu

That’s it. Open any site, click a text field, type `/`, and the shortcut menu appears.

<<<<<<< HEAD
| Path | Purpose |
|------|---------|
| `extension/` | MV3 extension (popup, options, content script, sample commands, OCR) |
| `design/logo/` | Extension logo brief, concepts, and Chrome icon kit (PVHMC brand) |
| `.cursor/skills/logo-design/` | Integrated [logo-design skill](https://github.com/kaankiziltug/logo-design-skill) (lite) |
| `reference/` | Internal reverse-engineering notes (not part of the end-user UI) |
=======
Need more detail? See [docs/install.md](docs/install.md).
>>>>>>> origin/main

---

## What you can do

### Slash shortcuts
Reusable snippets for acknowledgments, triage notes, resolutions, signatures, and anything else your team types often. Search filters as you type.

### Form fields
One shortcut can ask for caller name, priority, impact, and more before it inserts. Build fields with the Message toolbar — or type placeholders like `{{text:Caller Name}}`.

### On-device OCR (`/ocr`)
Capture a screen region or upload an image. Text is recognized locally (Tesseract), then turned into an intake checklist with:

- Structured fields  
- Discrepancies (Missing / Review Required)  
- Confidence highlights (yellow = verify against the image)  
- One-line normalized summary  

Nothing leaves your machine. No compare mode. No remote OCR service.

---

## Everyday use

| Goal | How |
|------|-----|
| Run a shortcut | Type `/` (or your trigger) → filter → Enter |
| Manage the library | Toolbar popup → **Manage commands**, or right-click the icon → Options |
| Add form fields | Options → Message toolbar (text, paragraph, dropdown, toggle, date, clipboard) |
| Read the field guide | Options sidebar → Form fields help, or open `extension/form-fields.html` |
| OCR a screenshot | Type `/ocr` on the top-level page → Select region or Upload |

Full walkthrough: [docs/guide.md](docs/guide.md).

---

## Sample shortcuts

Seeded on first install:

| Shortcut | Purpose |
|----------|---------|
| `/ack` | Ticket acknowledgment |
| `/triage` | Triage note with dropdowns + toggle |
| `/resolve` | Resolution summary |
| `/sig` | Signature |
| `/ocr` | Built-in OCR intake checklist |

Export / import your library anytime from the options page (JSON).

---

## Project layout

```
extension/          ← load this folder in Chrome
  popup.html        Toolbar popup
  options.html      Shortcut library + settings
  form-fields.html  In-extension field guide
  content/          Slash menu, form modal, OCR panel
  lib/              Shared helpers (fields, expand, OCR)
  ocr/vendor/       Offline Tesseract assets
  data/             Sample commands + intake template

docs/               Install + usage guides (this site)
reference/          Internal engineering notes (not part of the UI)
```

---

## Merging PRs (squash onto `main`)

Default merge style is **squash into `main`**. When you ask the agent to merge/squash, it should land every open PR onto `main` (see `AGENTS.md`).

| How | What |
|-----|------|
| Agent / local | `./scripts/merge-open-prs.sh` |
| GitHub UI | Actions → **Merge open PRs (squash → main)** → Run workflow |
| Per-PR | Auto-squash workflow queues merge when CI is green (enable **Allow auto-merge** in repo settings) |

Optional but recommended: protect `main` and require the **Verify extension** check so auto-merge waits for green CI.

## Support

<<<<<<< HEAD
Internal scaffold / v0.3.3 — load-unpacked distribution only. Includes `/ocr` with local Tesseract and intake checklist/discrepancy reports (no compare mode). Toolbar icons use the Ray Slash mark from `design/logo/` (maroon / gold sunburst from pvhmc.org, smoky-red border).
=======
Questions, bugs, or new shortcut ideas:

**[Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org)**

Internal tool for the PVHMC team — not published to the Chrome Web Store.
>>>>>>> origin/main
