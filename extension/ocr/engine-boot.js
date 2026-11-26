/**
 * engine.html boot gate.
 *
 * Production never opens this page (OCR uses offscreen). Chrome can still
 * session-restore a leftover engine popup from older builds — close it
 * immediately and do not load host.js / models.
 *
 * Debug only: open with ?wanted=1 to keep the window and load the host.
 */
(() => {
  const wanted =
    new URLSearchParams(location.search).get("wanted") === "1";

  if (wanted) {
    const load = (src, next) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => next?.();
      s.onerror = () =>
        console.error("[PVHMC OCR] failed to load", src);
      document.documentElement.appendChild(s);
    };
    load("vendor/tesseract.min.js", () => load("host.js"));
    return;
  }

  // Erase visible chrome before close so a restore flash is blank.
  try {
    document.title = "";
    document.documentElement.replaceChildren();
  } catch {
    /* ignore */
  }

  try {
    chrome.runtime.sendMessage({ type: "pvh-engine-self-close" }, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    /* ignore */
  }

  const bail = () => {
    try {
      window.close();
    } catch {
      /* ignore */
    }
    try {
      location.replace("about:blank");
    } catch {
      /* ignore */
    }
  };

  bail();
  setTimeout(bail, 0);
  setTimeout(bail, 100);
  setTimeout(bail, 500);
})();
