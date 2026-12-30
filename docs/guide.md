# User guide

A short tour of shortcuts, form fields, and on-device OCR for **PVHMC Slash Commands** (v0.8.19).

## Shortcuts

Shortcuts are reusable messages. Each one has:

- **Name** — what you see in the menu  
- **Shortcut** — what you type after `/` (for example `/hg`)  
- **Message** — the text that gets inserted (plain text + optional fields)

### Run a shortcut

1. Click into any editable field on any website (including Remedyforce).
2. Type your trigger (default `/`) and keep typing — **or** press **Ctrl+Shift+Space** (Mac: **⌘⇧Space**) to open the command palette without typing `/`.
3. **Exact match fires immediately** when you type the full shortcut (for example `/hg`) — no Enter or click. The palette hotkey always shows the menu so you can pick with ↑ / ↓.
4. Otherwise use ↑ / ↓ and **Enter**, or click a row in the filter menu.

Change the palette shortcut at `chrome://extensions` → **Keyboard shortcuts** → PVHMC Slash Commands.

Pick a look in **Options → Settings → Theme**. Current keeps the cream-and-burgundy Derma skin. The other choices are Flat clinical, Dark mode, Glass UI, High contrast, Night dim, and Compact. The choice applies immediately to the popup, options, form modal, save toast, slash menu, and OCR panel.

Competitor roadmap / future ideas: [competitive-research.md](competitive-research.md).

### Manage the library

Open **Manage commands** from the toolbar popup (or the extension Options page).

From there you can:

- Add, edit, and delete shortcuts  
- Search and scroll the library  
- Export / import JSON  
- Change the trigger character, theme, and enable/disable the extension (gear in the top bar)  
- Build Messages with the toolbar (fields, date, clipboard, OCR)  
- Test a shortcut in the built-in test box  

The toolbar popup itself is minimal: enable/disable, trigger, OCR, and **Manage commands**.

---

## Form fields

Form fields turn one Message into a tiny form. When you run the shortcut, you fill in values, then the finished text is inserted.

### Field types

| Type | Syntax | Use for |
|------|--------|---------|
| Text | `{{text:Caller Name}}` | Names, ticket numbers, short answers |
| Paragraph | `{{paragraph:Impact}}` | Longer notes |
| Dropdown | `{{dropdown:Priority\|Low,Medium,High,Critical}}` | Fixed choices |
| Toggle | `{{toggle:Needs Escalation}}…{{/toggle:Needs Escalation}}` | Optional sections |
| Date / time | `{{date:MM/dd/yyyy}}` or `{{date:DDDD\|+1d}}` | Inserted at expand time |
| Clipboard | `{{clipboard}}` | Current clipboard text |

Prefer the Message toolbar buttons in Options — they insert the correct syntax for you.

### Form dialog

- **Enter** inserts (new line inside paragraph fields).  
- Header **✕** or **Cancel** closes without inserting (clicking outside keeps progress).  
- Keys stay inside the dialog — they do **not** refresh or submit the Remedyforce page.

<p align="center">
  <img src="../extension/help/modal-runtime.png" alt="Runtime form dialog asking for triage field values" width="380" />
</p>

### Toggle tip

Start and end markers must use the **same** label. When the toggle is off, the whole block (including nested fields) is omitted.

**Full syntax, examples, screenshots, and walkthrough:** [Form fields guide](form-fields.md)  
Also available in the extension: Options → **Form fields guide**.

---

## OCR

OCR runs entirely on your machine (PP-OCR primary, Tesseract fallback). Nothing is uploaded. Pick an engine in **Options → Settings → OCR engine**.
**English documents only** — snips should be English text (forms, tickets, dialogs).

### Ways to start OCR

| Where | What |
|-------|------|
| Slash | Type `/ocr` on the **top-level** page (not inside an iframe) |
| Toolbar popup | One **OCR** button — uses a clipboard image if present, otherwise opens the OCR panel |
| OCR panel | **From clipboard**, Select region, Upload, or Ctrl+V |
| Options → Message toolbar | OCR button inserts plain recognized text into the shortcut you are editing |

### Windows Snipping Tool (Win+Shift+S)

Chrome extensions **cannot** take over the Win+Shift+S hotkey (Windows owns it). The snip still lands on the clipboard as an image — use that:

1. Press **Win+Shift+S** and select the area.  
2. Open the extension popup (or run `/ocr`).  
3. Click **OCR** — if a snip is on the clipboard it runs immediately; otherwise use **From clipboard** / Select region / Upload in the panel.  

Your snip runs through the same on-device OCR results modal.

### Intake checklist (`/ocr` or popup)

1. **Select region** — drag over the part of the screen you care about, or  
   **Upload image** — choose a screenshot file.
2. Wait for on-device recognition (first run may take a moment while models load).
3. A **results modal** opens with:
   - **Transcript** — always shown; yellow marks mean low confidence  
   - **Structured fields / Normalized / Confidence** — only when intake labels are found in the image  
   - **Discrepancies** — only when a detected field needs review  
4. Use **Copy** on any visible section, or insert transcript (and fields/report when intake matched).

### Accuracy upgrades (v0.8)

- **Lossless PNG** handoff (no JPEG compression before OCR).  
- **Smart preprocess** — contrast stretch / deskew only when needed; white margin after trim.  
- **Profiles** (Options → Settings): Auto / Document / Handwriting (ruled-line removal, adaptive threshold, line crops).  
- **Multi-PSM Tesseract** + per-line mode; **PP-OCR falls back** when empty or low confidence.  
- **TrOCR handwriting** engine for notes (Settings → OCR engine → TrOCR, or Auto + Handwriting profile).  

### What OCR will not do

- Call a cloud API  
- Transcribe non-English documents  
- Guess missing values  
- Run a side-by-side “compare” mode  
- Show empty intake sections when no labeled fields were detected

---

## Tips for Remedyforce

- Keep Messages ticket-ready: greeting, facts, next steps, signature.  
- Use dropdowns for priority / category so wording stays consistent.  
- Pair `/ocr` with a triage or intake shortcut when you start from a screenshot.  
- Exact short shortcuts (`/hg`, `/sd`, `/u`) are ideal for signatures and stock phrases — they fire as soon as you finish typing them.  
- Export your library before major Chrome profile changes.  
- Ticket-note snippets `/loa` and `/roa` only insert text — they do not automate Imprivata or LOA fields.

---

## Support

[Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org)
