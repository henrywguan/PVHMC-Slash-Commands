# User guide

A short tour of shortcuts, form fields, OCR, and service-desk workflow hotkeys for **PVHMC Slash Commands** (v0.5.5).

## Shortcuts

Shortcuts are reusable messages. Each one has:

- **Name** — what you see in the menu  
- **Shortcut** — what you type after `/` (for example `/hg`)  
- **Message** — the text that gets inserted (plain text + optional fields)

### Run a shortcut

1. Click into any editable field on any website (including Remedyforce).
2. Type your trigger (default `/`) and keep typing.
3. **Exact match fires immediately** — if what you typed matches a shortcut name exactly (for example `/hg`), it runs with no Enter or click.
4. Otherwise use ↑ / ↓ and **Enter**, or click a row in the filter menu.

### Manage the library

Open **Manage commands** from the toolbar popup (or the extension Options page).

From there you can:

- Add, edit, and delete shortcuts  
- Search and scroll the library  
- Export / import JSON  
- Change the trigger character and enable/disable the extension (gear in the top bar)  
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
- **Escape** or **Cancel** closes without inserting.  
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

OCR runs entirely on your machine (bundled Tesseract). Nothing is uploaded.

### Ways to start OCR

| Where | What |
|-------|------|
| Slash | Type `/ocr` on the **top-level** page (not inside an iframe) |
| Toolbar popup | Drop/upload, **From clipboard (Win+Shift+S)**, Ctrl+V paste, or **Capture region on page** |
| OCR panel | **From clipboard**, Select region, Upload, or Ctrl+V |
| Options → Message toolbar | OCR button inserts plain recognized text into the shortcut you are editing |

### Windows Snipping Tool (Win+Shift+S)

Chrome extensions **cannot** take over the Win+Shift+S hotkey (Windows owns it). The snip still lands on the clipboard as an image — use that:

1. Press **Win+Shift+S** and select the area.  
2. Open the extension popup (or run `/ocr`).  
3. Click **From clipboard (Win+Shift+S)**, or press **Ctrl+V** on the popup / OCR panel.  

Your snip runs through the same on-device OCR results modal.

### Intake checklist (`/ocr` or popup)

1. **Select region** — drag over the part of the screen you care about, or  
   **Upload image** — choose a screenshot file.
2. Wait for on-device recognition (first run may take a moment while the OCR engine loads).
3. A **results modal** opens with:
   - **Transcript** — yellow marks mean low confidence; fix typos if needed  
   - **Structured fields** — extracted labels/values only (nothing invented)  
   - **Discrepancies** — Missing / Review Required / Uncertain  
   - **Normalized** — one-line summary  
   - **Confidence summary** — High / Medium / Low per field  
4. Use **Copy** on any section, **Copy full report**, or insert transcript / fields / full report into the ticket.

### What OCR will not do

- Call a cloud API  
- Guess missing values  
- Run a side-by-side “compare” mode  

If a field is not visible in the image, it is marked **Missing**.

---

## Service-desk workflow hotkeys

Chrome-only ports of the old AHK + UIAutomation scripts. They click and fill **page DOM** (not Windows UI). On PVHMC Imprivata (`pvhvpwidgapp.pvhmc.org`) the hotkeys are always eligible; you should see a short “starting workflow…” toast, then the search prompt (or a clear error).

### Imprivata Identity Governance

| Hotkey | Slash | Action |
|--------|-------|--------|
| Ctrl+Alt+L | `/ilocate` | Search → locate / pick user |
| Ctrl+Alt+I | `/isuspend` | Search → Suspend |
| Ctrl+Alt+A | `/iactivate` | Search → Activate |

Prompts ask Full Name vs Employee ID, then run the same search + action flow as the AHK script. After updating the extension, **reload the IG tab** so content scripts refresh.

### Remedyforce LOA ticket

| Hotkey | Slash | Action |
|--------|-------|--------|
| Ctrl+Alt+T | `/loafill` | Parse Description, validate Short Description, fill Best Contact / Status / Request Definition / Urgency |
| Ctrl+Alt+Shift+T | `/loacheck` | Validate only (no field writes) |

Open the LOA ticket so Description and Short Description are visible (including inside iframes).

### Chrome shortcut settings

The **Ctrl+Alt+…** hotkeys are handled in-page (same combos as the old AHK scripts). Focus can be on the Salesforce shell — the extension asks every frame to run the workflow so Imprivata iframes still respond.

**Change the macros:** Options → gear → **Workflow hotkeys**. Check **Ctrl** and **Alt** (and Shift if needed), type the letter, or use **Record**. **Ctrl+Alt+letter is fully supported** in this editor. Reset restores the AHK defaults.

`chrome://extensions/shortcuts` is only for optional *global* shortcuts (address bar focused). Chrome’s UI **cannot** bind Ctrl+Alt together (AltGr conflict) — that is a browser limit, not ours. Use Options checkboxes for Ctrl+Alt+letter page hotkeys.

### Selector drift

Remedyforce Visualforce field ids (`j_id…`) can change when the page layout changes. Selectors live in `extension/content/workflows/selectors.js`. If a workflow cannot find a field, update the ids there (DevTools → inspect the input → copy `id`) and reload the extension.

Existing text snippets `/loa` and `/roa` are unchanged — they only insert ticket notes.

---

## Tips for Remedyforce

- Keep Messages ticket-ready: greeting, facts, next steps, signature.  
- Use dropdowns for priority / category so wording stays consistent.  
- Pair `/ocr` with a triage or intake shortcut when you start from a screenshot.  
- Exact short shortcuts (`/hg`, `/sd`, `/u`) are ideal for signatures and stock phrases — they fire as soon as you finish typing them.  
- Export your library before major Chrome profile changes.  
- Use `/loafill` / Ctrl+Alt+T on LOA tickets after the description is filled in.

---

## Support

[Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org)
