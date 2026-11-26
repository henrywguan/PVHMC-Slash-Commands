# Competitor research → improvement roadmap

PVHMC Slash Commands vs slash expanders, OCR tools, and Salesforce canned-text — prioritized for Service Desk, on-device privacy, and Remedyforce.

**Constraints:** hospital / PHI-adjacent work → stay on-device; no “upload to AI” path; plain-text ticket notes over rich HTML.

## Position today

You already combine three products most competitors ship separately:

- Slash snippets + fill-in forms (TextExpander / Text Blaze / Slash Anywhere territory)
- On-device multi-engine OCR + intake structuring (SnapOCR / Image-to-Text OCR territory)
- Internal distribution (shared-drive Chrome shortcut) with no account / no cloud OCR

## Competitor map

| Competitor | Category | Strengths vs you | Weaknesses vs you |
|---|---|---|---|
| [Text Blaze](https://chromewebstore.google.com/detail/text-blaze-templates-and/idgadaccgipmpannjkmfddolnnhmeklj) | Slash / templates | Folders, shared team libraries, if/else, Autopilot Tab-filling, Assistant search, context menu | Cloud/account for team sync; no OCR intake |
| [TextExpander](https://textexpander.com) | Cross-app snippets | Nested snippets, inline suggestions, analytics, SSO/HIPAA plans | Paid; no OCR; not purpose-built for RF intake |
| [Slash Anywhere](https://slashanywhere.com) | Slash palette | ⌘K-style hotkey (no `/`), command variants, clipboard history, AI-on-selection (BYOK) | Cloud sync; AI leaves device; shallow forms |
| [Magical](https://chromewebstore.google.com/detail/magical-text-expander-aut/iibninhmiggehlcdolcilmhacighjamp) | Autofill + transfer | Cross-tab data pull → CRM fill, Salesforce marketing | Privacy / cloud posture; not OCR-intake |
| [FormGoat.AI](https://chromewebstore.google.com/detail/formgoatai-%E2%80%93-ai-autofill/bfppichejcckhekcedhhlnjeahlnbkao) | Doc OCR → form fill | Maps document fields onto page inputs | Server OCR — poor fit for PVHMC |
| SnapOCR / Image to Text OCR / Simple Screenshot to Text | Region OCR | One-key capture, auto-copy, OCR history, multi-language, optional BYOK vision | No slash library / intake checklist |
| Salesforce Quick Text / Macros | Native SF | Merge fields from the record, console macros | SF-only; 4k char limit; no cross-app / OCR |

Sources: Chrome Web Store listings and vendor docs. Snapshot for roadmap planning — not a hands-on benchmark of every build.

## Recommended build order

Default priority: **Service Desk speed + team consistency**, without cloud accounts.

### P0 — biggest day-to-day wins

1. **Global command palette hotkey** (like Slash Anywhere / Text Blaze Assistant)  
   Open the slash menu with e.g. `Ctrl+Shift+Space` / `⌘⇧Space` even when `/` conflicts or focus is awkward. Chrome `commands` API + existing menu UI.

2. **Team shared library (local JSON sync)**  
   Competitors sell cloud sharing; you already ship via `\\pvhmc\shares\...`. Options: import team library from shared JSON with merge rules (seed + personal overrides).

3. **Folders / categories + favorites**  
   Group by triage, unlock, LOA/ROA, signatures. Filter chip or prefix in the slash menu.

### P1 — compound value

4. **Nested / composite snippets** — embed `/sig` or a footer inside longer macros.  
5. **Command variants** — one trigger (e.g. `/em`) → pick Email / Chat / Voicemail wording.  
6. **OCR keyboard shortcut + auto-copy + local history** — still on-device.  
7. **OCR → fill form-field placeholders** — map intake labels into `{{text:…}}` / dropdowns (FormGoat-class UX without server OCR).

### P2 — polish later

8. Context-menu “Insert shortcut” / “OCR this image”  
9. Site blocklist when page owns `/` (Notion-style)  
10. Lightweight local usage counts (“time saved”)  
11. Inline suggestion when typed text matches a known snippet  
12. Clipboard history palette (`/clip`) — local only, capped

### Explicitly deprioritize

- Cloud AI rewrite / BYOK vision OCR as a default path  
- Magical-style cross-tab scraping into Salesforce fields  
- Rich HTML / image snippets (Remedyforce notes want plain text)  
- Multi-language OCR packs (English-only is fine for PVHMC)

## First ship from this roadmap

**P0 #1 — Global palette hotkey** is implemented in the extension (`Ctrl+Shift+Space` / `⌘⇧Space`; change under `chrome://extensions` → Keyboard shortcuts).
