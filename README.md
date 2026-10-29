# PVHMC Slash Commands

Chrome MV3 extension with slash commands, form-field templates, and on-device OCR for BMC Remedyforce / Salesforce ticket workflows (PVHMC internal team).

| | |
|---|---|
| **Name** | PVHMC Slash Commands |
| **Author** | Henry Guan |
| **Contact** | [Henry.guan@pvhmc.org](mailto:Henry.guan@pvhmc.org) |
| **Version** | 0.3.3 (see `extension/manifest.json`) |
| **Distribution** | Internal only — **Load unpacked** (Developer mode). Not published to the Chrome Web Store. |

## Quick start (load unpacked)

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select the `extension/` folder in this repo
4. Pin **PVHMC Slash Commands**, open any site’s text field, type `/`  
   (works on all websites; still tuned for Remedyforce ticket wording)

## What’s included

| Path | Purpose |
|------|---------|
| `extension/` | MV3 extension (popup, options, content script, sample commands, OCR) |
| `design/logo/` | Extension logo brief, concepts, and Chrome icon kit (PVHMC brand) |
| `.cursor/skills/logo-design/` | Integrated [logo-design skill](https://github.com/kaankiziltug/logo-design-skill) (lite) |
| `reference/` | Internal reverse-engineering notes (not part of the end-user UI) |

### Extension surfaces

- **Toolbar popup** — enable/disable, trigger character, command list, link to options
- **Options page** — shortcut library (add / export / import, unlimited list), Settings (top right), Support Center + For errors → `Henry.guan@pvhmc.org`
- **Form fields guide** — `extension/form-fields.html` (plain-language explanation + examples)
- **Content script** — `/` menu in editable fields on **all websites** (`<all_urls>`); form-field modal before insert
- **`/ocr`** — on-device OCR: region/upload → confidence highlights → intake fields, discrepancies, normalized line, confidence summary (no API, no compare mode)

### Form field authoring

See the in-extension guide (`form-fields.html`) or:

```
{{text:Caller Name}}
{{paragraph:Impact}}
{{dropdown:Priority|Low,Medium,High,Critical}}
{{toggle:Needs Escalation}}
Escalated to: {{text:Escalation Target}}
{{/toggle:Needs Escalation}}
```

## Sample commands

Seeded on first install from `extension/data/sample-commands.json`:

- `/ack` — ticket acknowledgment  
- `/triage` — triage note with dropdowns + toggle  
- `/resolve` — resolution summary  
- `/sig` — signature  

Built-in:

- `/ocr` — on-device OCR intake checklist (structured fields, discrepancies, confidence)  

## Status

Internal scaffold / v0.3.3 — load-unpacked distribution only. Includes `/ocr` with local Tesseract and intake checklist/discrepancy reports (no compare mode). Toolbar icons use the Ray Slash mark from `design/logo/` (maroon / gold sunburst from pvhmc.org, smoky-red border).
