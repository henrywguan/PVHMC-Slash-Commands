# User guide

A short tour of shortcuts, form fields, and on-device OCR.

## Shortcuts

Shortcuts are reusable messages. Each one has:

- **Name** — what you see in the menu  
- **Shortcut** — what you type after `/` (for example `/ack`)  
- **Message** — the text that gets inserted (plain text + optional fields)

### Run a shortcut

1. Click into any editable field on any website.
2. Type your trigger (default `/`) and keep typing to filter.
3. Use ↑ / ↓ and **Enter**, or click a row.

### Manage the library

Open **Manage commands** from the toolbar popup (or the extension Options page).

From there you can:

- Add, edit, and delete shortcuts  
- Search the library  
- Export / import JSON  
- Change the trigger character and enable/disable the extension  
- Test a shortcut in the built-in test box  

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

### Toggle tip

Start and end markers must use the **same** label. When the toggle is off, the whole block (including nested fields) is omitted.

More examples live in the in-extension guide: `extension/form-fields.html`.

---

## OCR intake (`/ocr`)

`/ocr` opens a panel on the **top-level** page (not inside an iframe).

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

## Tips for Remedyforce

- Keep Messages ticket-ready: greeting, facts, next steps, signature.  
- Use dropdowns for priority / category so wording stays consistent.  
- Pair `/ocr` with a triage or intake shortcut when you start from a screenshot.  
- Export your library before major Chrome profile changes.

---

## Support

[Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org)
