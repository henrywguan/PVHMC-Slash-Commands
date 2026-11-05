# PVHMC Slash Commands

Type `/` in any text field → exact shortcuts run instantly → otherwise pick from the menu and insert ticket-ready text. Service-desk hotkeys automate Imprivata and LOA ticket fields in-page.

Built for PVHMC’s Remedyforce / Salesforce workflows. Runs entirely in Chrome — no cloud API, no Chrome Web Store publish. Load it unpacked and you’re set.

<p align="center">
  <img src="docs/logo.png" alt="PVHMC Slash Commands" width="128" height="128" />
</p>

| | |
|---|---|
| **Author** | Henry Guan |
| **Contact** | [Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org) |
| **Version** | 0.5.17 |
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

## Service Desk: AHK / UIA macros (sketch)

Imprivata + LOA desk macros are moving back to **AutoHotkey v2 + UIA v2** on the Helpdesk share, started from Chrome via Native Messaging (more reliable than DOM automation for those apps).

Share root: `\\pvhmc\shares\Helpdesk\Service Desk\PVHMC-Slash-Commands\`

Sketch + install notes: **[docs/ahk-bridge.md](docs/ahk-bridge.md)** · [`ahk/`](ahk/) · [`native-host/`](native-host/)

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
Reusable snippets for acknowledgments, triage notes, resolutions, signatures, and anything else your team types often. The menu filters as you type; an exact shortcut name runs immediately.

### Form fields
One shortcut can ask for caller name, priority, impact, and more before it inserts. Build fields with the Message toolbar — or type placeholders like `{{text:Caller Name}}`.

<p align="center">
  <img src="extension/help/modal-runtime.png" alt="Form dialog that appears when a shortcut has fields" width="360" />
  &nbsp;
  <img src="extension/help/modal-insert-field.png" alt="Text Field builder in Options" width="360" />
</p>

**Guide:** [docs/form-fields.md](docs/form-fields.md) · also **Options → Form fields guide**

### Workflow hotkeys (Imprivata + LOA)
Ported from AHK/UIAutomation into Chrome DOM actions:

| Hotkey | Slash | What it does |
|--------|-------|----------------|
| Alt+L / I / A | `/ilocate` `/isuspend` `/iactivate` | Imprivata locate / suspend / activate |
| Alt+T | `/loafill` | Fill LOA Remedyforce fields from Description |
| Alt+Shift+T | `/loacheck` | Validate LOA ticket only |

Details: [docs/guide.md](docs/guide.md#service-desk-workflow-hotkeys).

### On-device OCR
Start from `/ocr`, the toolbar popup (drop image or capture region), or the Options Message toolbar (insert plain text into a shortcut). Recognition is local (Tesseract). Intake mode produces:

- Structured fields  
- Discrepancies (Missing / Review Required)  
- Confidence highlights (yellow = verify against the image)  
- One-line normalized summary  
- Copy per section or copy the full report  

Nothing leaves your machine. No compare mode. No remote OCR service.

---

## Everyday use

| Goal | How |
|------|-----|
| Run a shortcut | Type `/` (or your trigger). Exact match → runs now; otherwise filter → Enter |
| Manage the library | Toolbar popup → **Manage commands**, or right-click the icon → Options |
| Add form fields | Options → Message toolbar (text, paragraph, dropdown, toggle, date, clipboard, OCR) |
| Read the field guide | [docs/form-fields.md](docs/form-fields.md) or Options → Form fields guide |
| OCR a screenshot | `/ocr`, popup drop/region/clipboard, or Options OCR button |
| OCR a Win+Shift+S snip | Snip → open popup → **From clipboard** (or Ctrl+V) |
| Update the extension | Publish to the shared drive; team relaunches via the [Chrome shortcut](docs/team-chrome-shortcut.md) |

Full walkthrough: [docs/guide.md](docs/guide.md).

---

## Docs

| Doc | What’s inside |
|-----|----------------|
| [Install](docs/install.md) | Load unpacked, update from a server folder, permissions |
| [Team Chrome shortcut](docs/team-chrome-shortcut.md) | Shared-drive shortcut so the team stays current without reinstalling |
| [User guide](docs/guide.md) | Shortcuts, exact match, OCR, Remedyforce tips |
| [Form fields](docs/form-fields.md) | Full syntax, examples, modal screenshots, dialog keys, quick reference |

---

## Sample shortcuts

Seeded from `extension/data/sample-commands.json` (Service Desk library):

| Shortcut | Purpose |
|----------|---------|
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
| `/ilocate` `/isuspend` `/iactivate` | Imprivata UI workflows |
| `/loafill` `/loacheck` | LOA ticket fill / validate |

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
  data/             Sample commands + intake template

docs/               Install, user guide, form-fields guide, logo
design/logo/        Logo brief, concepts, and icon kit
.cursor/skills/     Integrated logo-design skill (lite)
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

Questions, bugs, or new shortcut ideas:

**[Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org)**

Internal tool for the PVHMC team — not published to the Chrome Web Store.
