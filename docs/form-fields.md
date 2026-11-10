# Form fields guide

Form fields turn one shortcut **Message** into a small form. You add placeholders while you build the shortcut. When someone runs it, a dialog asks for those details, then the finished text is inserted into the ticket.

The same guide ships inside the extension as **Options → Form fields guide** (`extension/form-fields.html`).

---

## How it works

1. Open a shortcut in **Options** and go to the **Message** box.
2. Use the toolbar above Message (text, paragraph, dropdown, toggle, date, clipboard, OCR) — or type a placeholder such as `{{text:Caller Name}}`.
3. On any website, type the shortcut (for example `/prapi`). Exact matches run immediately; otherwise pick from the menu.
4. If the Message has form fields, a dialog asks for each value.
5. Press **Enter** or click **Insert**. Your answers replace the placeholders. Close only with the header **✕** or **Cancel** — clicking outside the dialog keeps your in-progress answers.

**Date** and **clipboard** placeholders fill automatically when the shortcut expands — they do not appear in the form dialog.

<p align="center">
  <img src="../extension/help/modal-runtime.png" alt="Runtime form dialog: Triage note with Caller Name, Priority, Needs Escalation, Escalation Target, and Notes" width="420" />
</p>

<p align="center"><em>When you run a shortcut that has form fields, this dialog asks for each value before inserting.</em></p>

### Dialog keys (Remedyforce-safe)

While the form dialog is open:

| Key | Behavior |
|-----|----------|
| **Enter** | Inserts (except inside a paragraph field, where Enter adds a new line) |
| **✕** (header) / **Cancel** | Closes without inserting |
| Click outside / **Escape** | Does **not** close (progress kept) |

Enter never refreshes or submits the underlying Remedyforce / Salesforce page.

---

## Single-line text

Use for short answers on one line: names, ticket numbers, phone extensions, and similar.

**Toolbar:** Text Field — opens a builder dialog so you can name the field without typing the syntax by hand.

<p align="center">
  <img src="../extension/help/modal-insert-field.png" alt="Options Text Field builder dialog with Field name Caller Name" width="400" />
</p>

<p align="center"><em>Builder dialog from the Message toolbar (paragraph, dropdown, and toggle use the same frame).</em></p>

```
{{text:Caller Name}}
```

**Example message**

```
Hi {{text:Caller Name}},

Thanks for contacting IT.
```

**What gets inserted** (Caller Name → *Jordan Lee*)

```
Hi Jordan Lee,

Thanks for contacting IT.
```

---

## Paragraph (multi-line)

Use for longer notes that may span several lines: impact, steps taken, or a free-form description.

**Toolbar:** Paragraph Field

```
{{paragraph:Impact}}
```

**Example message**

```
Impact:
{{paragraph:Impact}}
```

**What gets inserted** (Impact → *Unable to print from 3rd floor*)

```
Impact:
Unable to print from 3rd floor
```

---

## Dropdown

Use when the answer must be one of a fixed list. Put the field name, then a `|`, then choices separated by commas. The toolbar asks for at least two choices.

**Toolbar:** Dropdown Field

```
{{dropdown:Priority|Low,Medium,High,Critical}}
```

**Example message**

```
Priority: {{dropdown:Priority|Low,Medium,High,Critical}}
```

**What gets inserted** (if you pick *High*)

```
Priority: High
```

---

## Toggle (optional block)

Use to include or skip a whole section. Wrap the optional text between a start and end marker that use the **same** name. Fields inside the block only appear in the form when the toggle is on.

**Toolbar:** Toggle Section — inserts matching start and end markers and places the cursor between them.

```
{{toggle:Needs Escalation}}
Escalated to: {{text:Escalation Target}}
{{/toggle:Needs Escalation}}
```

| Toggle | Result |
|--------|--------|
| **On** (Escalation Target → *Network Ops*) | `Escalated to: Network Ops` |
| **Off** | Nothing for that block (nested fields omitted too) |

---

## Date & time

Inserts the date or time **when the shortcut expands**, not when you build it. Prefer the calendar button so you can preview the format and optional offset.

**Toolbar:** Date & time — pick a format and an optional offset, then preview what will be inserted.

<p align="center">
  <img src="../extension/help/modal-datetime.png" alt="Date and Time Command dialog with Numeric date selected and offset +1d" width="400" />
</p>

<p align="center"><em>Date &amp; time builder in Options. The value is calculated when the shortcut expands.</em></p>

```
{{date:MM/dd/yyyy}}
{{date:DDDD|+1d}}
```

**Example message**

```
Follow up by: {{date:MM/dd/yyyy|+1d}}
```

**What gets inserted** (if today is 10/30/2026 and offset is `+1d`)

```
Follow up by: 10/31/2026
```

### Common formats

| Format | Meaning |
|--------|---------|
| `MM/dd/yyyy` | Numeric date |
| `DDDD` | Long full date (weekday, month, day, year) |
| `DDD` | Short full date (month, day, year) |
| `HH:mm` | 24-hour time |
| `hh:mm a` | 12-hour time with AM/PM |

### Optional time offsets

Add an offset after the format with a `|`. You can combine several pieces separated by spaces.

| Offset | Meaning |
|--------|---------|
| `+1d` | One day ahead |
| `-2w` | Two weeks ago |
| `+1M +1d` | One month and one day ahead |

Units: `ms`, `s`, `m`, `h`, `d`, `w`, `M`, `Q`, `y`.

---

## Clipboard

When the shortcut expands, that spot is replaced with whatever text is currently on your clipboard. Nothing is asked in the form dialog.

**Toolbar:** Clipboard

```
{{clipboard}}
```

**Example message**

```
Copied reference:
{{clipboard}}
```

**What gets inserted** (clipboard → *INC0012345*)

```
Copied reference:
INC0012345
```

---

## OCR into a Message

From Options, the Message toolbar includes an **OCR** button. Upload a screenshot and the recognized plain text is inserted at the cursor — useful when building custom shortcuts from printed or on-screen content.

For a full intake checklist (transcript, discrepancies, confidence), use `/ocr` on a page or the **OCR** section in the toolbar popup instead.

---

## Full example

One Message that mixes text, a dropdown, and a toggle:

```
Caller: {{text:Caller Name}}
Priority: {{dropdown:Priority|Low,Medium,High,Critical}}
{{toggle:Needs Escalation}}
Escalated to: {{text:Escalation Target}}
{{/toggle:Needs Escalation}}
Notes: {{paragraph:Notes}}
```

<p align="center">
  <img src="../extension/help/modal-runtime.png" alt="Filled Triage note form matching the full example Message" width="420" />
</p>

<p align="center"><em>The same Message as a filled-in form — toggle on, so Escalation Target stays visible.</em></p>

**Toggle on**

```
Caller: Jordan Lee
Priority: High
Escalated to: Network Ops
Notes: Printer offline on 3rd floor
```

**Toggle off**

```
Caller: Jordan Lee
Priority: High
Notes: Printer offline on 3rd floor
```

---

## Quick reference

| What you want | Syntax |
|---------------|--------|
| Short text | `{{text:Label}}` |
| Long text | `{{paragraph:Label}}` |
| Choose from a list | `{{dropdown:Label\|Option A,Option B}}` |
| Optional section | `{{toggle:Label}}…{{/toggle:Label}}` |
| Date / time | `{{date:MM/dd/yyyy}}` or `{{date:DDDD\|+1d}}` |
| Clipboard | `{{clipboard}}` |

---

## Tips

- Use clear labels — they appear as the form’s field names (`Caller Name`, `Ticket Number`).
- You can mix plain text and several fields in one Message.
- Toggle start and end markers must use the **exact same** label.
- Prefer the Message toolbar — it inserts the correct syntax for you.
- Try a shortcut in the **Test box** on the options page. It fills demo values so you can see the shape of the result (no form dialog).
- Seeded Service Desk shortcuts such as `/prapi` and `/pvhmc` already use text fields — open them in Options to see real examples.

---

## Support

Questions? [Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org)
