# PVHMC Slash Commands

Type `/` in any text field → exact shortcuts run instantly → otherwise pick from the menu and insert ticket-ready text. On-device OCR fills intake checklists from screenshots.

Built for PVHMC’s Remedyforce / Salesforce work. Runs entirely in Chrome — no cloud API, no Chrome Web Store publish. Load it unpacked and you’re set.

<p align="center">
  <img src="docs/logo.png" alt="PVHMC Slash Commands" width="128" height="128" />
</p>

| | |
|---|---|
| **Author** | Henry Guan |
| **Contact** | [Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org) |
| **Version** | 0.8.17 |
| **Chrome** | Manifest V3 · Chrome 114+ |
| **Distribution** | Internal — load unpacked (or from a local/shared server folder) |

---

## Install in one minute

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and choose the `extension/` folder in this repo
4. Pin **PVHMC Slash Commands** from the puzzle-piece menu

That’s it. Open any site, click a text field, type `/`, and shortcuts appear. Exact matches (for example `/hg`) fire as soon as they match — no Enter needed.

Need more detail? See [docs/install.md](docs/install.md).

---

## Service Desk: shared-drive Chrome shortcut

For the Service Desk team, install once with a desktop shortcut that loads the extension from the helpdesk share. When the shared folder is updated, everyone gets the new version the next time they quit Chrome and reopen from that shortcut — no per-person reinstall.

### Shortcut Target

```text
"C:\Program Files\Google\Chrome\Application\chrome.exe" --load-extension="\\pvhmc\shares\helpdesk\servicedesk\pvhmc-slash-commands\extension"
```

### Create it (once per PC)

1. Desktop → **New** → **Shortcut**
2. Paste the Target above → **Next**
3. Name it **PVHMC Chrome (Slash Commands)** → **Finish**
4. Always open Chrome from **this** shortcut (not the normal Chrome icon)
5. Pin **PVHMC Slash Commands** from the puzzle-piece menu

### Keeping the team current

| Who | What they do |
|-----|----------------|
| **Maintainer** | Copy the latest `extension` folder onto `\\pvhmc\shares\helpdesk\servicedesk\pvhmc-slash-commands\` |
| **Everyone else** | Fully quit Chrome, then reopen with the **PVHMC Chrome** shortcut |

Personal slash-command libraries stay in each person’s Chrome storage and are not wiped by an update.

Full write-up: [docs/team-chrome-shortcut.md](docs/team-chrome-shortcut.md)

---

## What you can do

### Slash shortcuts
Reusable snippets for acknowledgments, triage notes, resolutions, signatures, and anything else your team types often. The menu filters as you type; an exact shortcut name runs immediately. Or press **Ctrl+Shift+Space** (Mac: **⌘⇧Space**) in a text field to open the command palette without typing `/` — change the key under `chrome://extensions` → Keyboard shortcuts.

Roadmap vs other tools: [docs/competitive-research.md](docs/competitive-research.md).

### Form fields
One shortcut can ask for caller name, priority, impact, and more before it inserts. Build fields with the Message toolbar — or type placeholders like `{{text:Caller Name}}`.

<p align="center">
  <img src="extension/help/modal-runtime.png" alt="Form dialog that appears when a shortcut has fields" width="360" />
  &nbsp;
  <img src="extension/help/modal-insert-field.png" alt="Text Field builder in Options" width="360" />
</p>

**Guide:** [docs/form-fields.md](docs/form-fields.md) · also **Options → Form fields guide**

### On-device OCR
Start from `/ocr`, the toolbar **OCR** button (clipboard-first, or opens the panel), or the Options Message toolbar (insert plain text into a shortcut). Recognition is local — **PP-OCR** + **Tesseract** (multi-PSM) with **TrOCR** for handwriting. Options → Settings picks engine and preprocess profile (document / handwriting / auto). Nothing leaves your PC.

Pipeline upgrades: lossless PNG handoff, smart contrast/deskew, white margins, line crops, and confidence-based fallback. Intake mode produces structured fields only when labels are detected (otherwise transcript + confidence highlights).

Rebuild vendored models after cloning: `npm install && npm run vendor:ocr`.

---

## Everyday use

| Goal | How |
|------|-----|
| Run a shortcut | Type `/` (or your trigger). Exact match → runs now; otherwise filter → Enter |
| Manage the library | Toolbar popup → **Manage commands**, or right-click the icon → Options |
| Add form fields | Options → Message toolbar (text, paragraph, dropdown, toggle, date, clipboard, OCR) |
| Read the field guide | [docs/form-fields.md](docs/form-fields.md) or Options → Form fields guide |
| OCR a screenshot | `/ocr`, toolbar **OCR** button, or Options Message → OCR |
| Update the extension | Publish to the shared drive; team relaunches via the [Chrome shortcut](docs/team-chrome-shortcut.md) |

---

## Seeded samples (first install)

| Shortcut | Name |
|----------|------|
| `/hg` | Henry Guan |
| `/prapi` | Password Reset - API |
| `/sd` | Service Desk |
| `/pvhmc` | Citrix Workspace - Domain |
| `/apr` | Account Password Reset |
| `/u` | Account Unlock |
| `/em` | Emailed Ticket - Service Desk |
| `/report` | Reporting |
| `/power` | Powerchart |
| `/loa` | Inactivate User (ticket note) |
| `/roa` | Activate User (ticket note) |
| `/create` | New Office Staff User |
| `/extend` | Office Staff Extension |
| `/ocr` | Built-in OCR intake checklist |

Export / import your library anytime from the options page (JSON). Your personal shortcuts survive extension updates.

---

## Project layout

```
extension/          ← load this folder in Chrome
  popup.html        Toolbar popup (enable, trigger, OCR, Manage commands)
  options.html      Shortcut library + settings
  form-fields.html  In-extension field guide
  content/          Slash menu, form modal, OCR panel
  lib/              Shared helpers (fields, expand, OCR)
  icons/            Ray Slash toolbar icons (PVHMC brand)
  ocr/vendor/       Offline Tesseract assets
  ocr/ppocr/        PP-OCR ONNX + ORT WASM
  ocr/trocr/        TrOCR handwriting (quantized ONNX)
  data/             Sample commands + intake template

docs/               Install, user guide, form-fields guide, competitive research, logo
design/logo/        Logo brief, concepts, and icon kit
.cursor/skills/     Integrated logo-design skill (lite)
reference/          Internal engineering notes (not part of the UI)
```

---

## Maintainer notes

Prefer one PR into `main` at a time. When Henry says merge / squash:

| Where | What |
|-------|------|
| GitHub UI | Actions → **Merge open PRs (squash → main)** → Run workflow |
| Per-PR | Auto-squash workflow queues merge when CI is green (enable **Allow auto-merge** in repo settings) |
| Local / script | `./scripts/merge-open-prs.sh` |

---

## Support

[Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org)
