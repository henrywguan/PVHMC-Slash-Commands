# TextZen 2.4.4 — file map & extraction notes

## Unpacked layout

```
unpacked/
  manifest.json
  service-worker-loader.js      # imports assets/te-chunk-25149c18.js
  options.html                  # SPA shell → te-chunk-0d66d58a.js
  offscreen.html
  assets/te-chunk-*.js|css      # Vite-hashed bundles (minified)
  img/*.png                     # toolbar icons
  icons/logo.svg|ico
  nativeImport/RemapBrowser.js
  paywall/wall.2.1.3.js
  src/offscreen/*.mjs|js
  _locales/*/messages.json
```

## Key bundles

| Chunk | Role (approx.) |
|-------|----------------|
| `te-chunk-25149c18.js` | Service worker: action→options, install seeds, messaging |
| `te-chunk-0d66d58a.js` | Options / editor SPA (Quill blots for form fields) |
| `te-chunk-4643d10c.js` | Form-field command classes + expand helpers |
| `te-chunk-a4944462.js` | FormFieldsModal UI |
| `te-chunk-847ebf5d.js` | Shared libs (storage, models, …) |
| `te-chunk-ec2f5abf.js` / `te-chunk-c253467a.js` | Content-script entry stubs |

## Useful ripgrep / python probes

```bash
# Form field command types
rg -o 'textFieldCommand|paragraphFieldCommand|dropdownFieldCommand|toggleFieldCommand' assets

# HTML blot attributes
rg -n 'setAttribute\(xt\.(id|type|config)' assets/te-chunk-4643d10c.js

# Icon click behavior
rg -n 'action\.onClicked|openOptionsPage' assets/te-chunk-25149c18.js
```

## Legal / hygiene

- ZIP is third-party proprietary software used **only** as a local reverse-engineering reference.
- Do **not** copy TextZen minified bundles, OAuth client IDs, Firebase keys, or paywall code into `extension/`.
- `unpacked/` is gitignored; keep the ZIP + these notes in-repo for reproducible REA.
