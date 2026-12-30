/**
 * Theme picker helpers. Classic script so content scripts and extension
 * pages can share the same IDs. Never stamps the host page's <html>.
 */
(function (root) {
  const THEME_IDS = [
    "current",
    "flat",
    "dark",
    "glass",
    "contrast",
    "night",
    "compact"
  ];

  const THEME_META = {
    current: { label: "Current", hint: "Cream and burgundy Derma" },
    flat: { label: "Flat clinical", hint: "Clean sage surfaces" },
    dark: { label: "Dark mode", hint: "Low-light burgundy" },
    glass: { label: "Glass UI", hint: "Frosted chrome, solid fields" },
    contrast: { label: "High contrast", hint: "Black, white, and yellow" },
    night: { label: "Night dim", hint: "Warm dim for late shifts" },
    compact: { label: "Compact", hint: "Tighter layout, same colors" }
  };

  const CONTENT_ROOT_SELECTOR = [
    ".pvh-slash-menu",
    ".pvh-slash-overlay",
    ".pvh-ocr-modal-root",
    ".pvh-ocr-overlay",
    ".pvh-ocr-overlay-hint"
  ].join(",");

  function normalizeTheme(value) {
    return THEME_IDS.includes(value) ? value : "current";
  }

  function colorSchemeFor(theme) {
    return theme === "dark" || theme === "night" ? "dark" : "light";
  }

  function isExtensionPage() {
    try {
      return root.location?.protocol === "chrome-extension:";
    } catch {
      return false;
    }
  }

  function stampContentRoots(theme, doc) {
    const id = normalizeTheme(theme);
    doc.querySelectorAll(CONTENT_ROOT_SELECTOR).forEach((el) => {
      el.setAttribute("data-pvh-theme", id);
    });
  }

  function applyTheme(theme, doc = document) {
    const id = normalizeTheme(theme);
    if (isExtensionPage()) {
      const html = doc.documentElement;
      html.classList.add("pvh-theme-root");
      html.setAttribute("data-pvh-theme", id);
      html.style.colorScheme = colorSchemeFor(id);
    }
    stampContentRoots(id, doc);
    return id;
  }

  async function readStoredTheme() {
    try {
      const data = await chrome.storage.local.get("settings");
      return normalizeTheme(data.settings?.theme);
    } catch {
      return "current";
    }
  }

  let currentTheme = "current";
  let watching = false;

  function observeNewRoots() {
    if (watching || typeof MutationObserver === "undefined") return;
    watching = true;
    const observer = new MutationObserver(() => {
      stampContentRoots(currentTheme, document);
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  async function initTheme() {
    currentTheme = await readStoredTheme();
    applyTheme(currentTheme);
    observeNewRoots();
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes.settings) return;
        currentTheme = normalizeTheme(changes.settings.newValue?.theme);
        applyTheme(currentTheme);
      });
    } catch {
      // Content scripts always have chrome.storage; ignore missing API.
    }
    return currentTheme;
  }

  root.PvhTheme = {
    THEME_IDS,
    THEME_META,
    CONTENT_ROOT_SELECTOR,
    normalizeTheme,
    colorSchemeFor,
    applyTheme,
    stampContentRoots,
    readStoredTheme,
    initTheme
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        void initTheme();
      });
    } else {
      void initTheme();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
