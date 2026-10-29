# TextZen reverse-engineering analysis (REA)

Reference material for building PVHMC Remedyforce slash commands.

## Source

| Item | Value |
|------|-------|
| Product | Text Zen (text expander Chrome extension) |
| Version | **2.4.4** |
| ZIP | [`Text-Zen-2.4.4.zip`](./Text-Zen-2.4.4.zip) |
| Upstream release | https://github.com/mpodreshetnikov/text-zen-releases/releases/tag/2.4.4 |
| Manual install docs | https://www.textzen.app/docs/manual-install |

Unpack locally (gitignored):

```bash
unzip Text-Zen-2.4.4.zip -d unpacked
```

## Architecture snapshot (MV3)

- **`manifest_version: 3`**
- **Service worker**: `service-worker-loader.js` → `assets/te-chunk-25149c18.js`
- **Icon action**: no `default_popup` — `chrome.action.onClicked` → `chrome.runtime.openOptionsPage()`
- **Options UI**: `options.html` (Vite/React SPA in hashed `te-chunk-*.js`)
- **Content scripts**: injected on `<all_urls>` (`all_frames: true` for one script)
- **Permissions**: `storage`, `unlimitedStorage`, `clipboardRead/Write`, `activeTab`, `tabs`, `scripting`, `offscreen`, `identity`
- **Offscreen document**: clipboard / font helpers under `src/offscreen/`

## Slash / shortcut model

Default seeded shortcuts (from background install handler):

| Shortcut | Expanded |
|----------|----------|
| `/name` | `James Bond` |
| `/email` | `james.bond@gmail.com` |
| `/today` | date/time command blot |

Shortcuts are stored as objects with name, trigger (e.g. `/email`), and HTML `expanded` body.

Dropdown command palette trigger defaults to `//` (separate from individual shortcut strings).

## Form fields (power text)

Form fields are **embedded commands** inside snippet HTML, not free-text `{{placeholders}}` at runtime.

### Encoding

Each field is a span blot:

```html
<span
  data-id="<uuid>"
  data-type="textFieldCommand"
  data-config="{&quot;fieldName&quot;:&quot;Patient&quot;,&quot;defaultValue&quot;:&quot;&quot;}"
  class="custom-command"
></span>
```

Attribute names observed: `data-id`, `data-type`, `data-config` (JSON string).

### Field command types

| `data-type` | Field kind | Config highlights |
|-------------|------------|-------------------|
| `textFieldCommand` | Single-line text | `fieldName`, `defaultValue` |
| `paragraphFieldCommand` | Multi-line text | `fieldName`, `defaultValue` |
| `dropdownFieldCommand` | Select / multi-select | `fieldName`, `options[]`, `multiselect`, `delimiter` |
| `toggleFieldCommand` | Conditional block | `fieldName`, `markerType`=`start`\|`end`, `defaultEnabled` |
| `dateTimeCommand` | Dynamic date/time | `format` (e.g. `DDDD`) |

Field-type enum names in bundle: `TEXT_SINGLE_LINE`, `TEXT_MULTI_LINE` (`paragraphField`), `DROPDOWN` (`dropdownField`), `TOGGLE` (`toggleField`).

### Runtime UX

1. Detect form-field commands in the expanded HTML.
2. Open **FormFieldsModal** (Ant Design form) to collect values.
3. Substitute values into the DOM (`formFieldValues` map) before inserting into the focused input / contenteditable.
4. Free-tier daily limits exist remotely (`formFieldsDailyFreeLimit`, `dropdownDailyFreeLimit`) — **not** carried into our internal scaffold.

## What we replicate in PVHMC Slash Commands

| TextZen concept | Our scaffold |
|-----------------|--------------|
| MV3 + service worker | Yes |
| Options page for library CRUD | `extension/options.html` |
| Icon entry point | **Popup** (`action.default_popup`) + link to options (TextZen opens options only) |
| `/shortcut` expansion | Content script slash menu + expand pipeline |
| Form field types | text / paragraph / dropdown / toggle via `{{…}}` authoring → `custom-command` spans |
| Salesforce/Remedyforce focus | Host matches tuned for Force.com / Lightning; still works in generic text fields |

See [`NOTES.md`](./NOTES.md) for file map and extraction commands.
