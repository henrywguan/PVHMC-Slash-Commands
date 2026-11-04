/**
 * OCR client — recognition runs in an extension offscreen document so
 * Tesseract Workers are not blocked by the host page origin / CSP
 * (e.g. https://xd.pvhmc.org).
 *
 * Images are sent to the service worker as data URLs (not written from
 * content scripts into chrome.storage.session — that API is blocked in
 * untrusted contexts by default and was misreported as "too large").
 * The service worker parks the image and hands the offscreen host a key.
 */
(function (root) {
  const DEFAULT_THRESHOLD = 70;

  /** Downscale large images for speed while keeping form text readable. */
  async function prepareImage(sourceCanvasOrUrl, maxSide = 1600) {
    const img = await loadImage(sourceCanvasOrUrl);
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  }

  function loadImage(src) {
    if (src instanceof HTMLCanvasElement) return Promise.resolve(src);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function wordsFromRaw(rawWords, threshold) {
    const words = [];
    (rawWords || []).forEach((w) => {
      const text = (w.text || "").trim();
      if (!text) return;
      const confidence = Number(w.confidence) || 0;
      words.push({
        text,
        confidence,
        low: confidence < threshold,
        bbox: w.bbox || null
      });
    });
    return words;
  }

  /** Build HTML transcript with low-confidence words highlighted. */
  function buildHighlightedHtml(words, plainText, threshold = DEFAULT_THRESHOLD) {
    if (!words.length) {
      return escapeHtml(plainText || "").replace(/\n/g, "<br>");
    }

    let html = "";
    let prev = null;
    words.forEach((w) => {
      const text = w.text || "";
      if (!text.trim()) return;
      if (prev) {
        const sameLine =
          prev.bbox &&
          w.bbox &&
          Math.abs((w.bbox.y0 || 0) - (prev.bbox.y0 || 0)) < 18;
        html += sameLine ? " " : "<br>";
      }
      const conf = Number(w.confidence) || 0;
      const safe = escapeHtml(text);
      html +=
        conf < threshold
          ? `<mark class="ocr-low" title="Confidence ${Math.round(
              conf
            )}%">${safe}</mark>`
          : safe;
      prev = w;
    });
    return html;
  }

  function notifyProgress(options, status, progress) {
    if (typeof options.onProgress === "function") {
      options.onProgress({ status, progress });
    }
  }

  async function recognize(imageSource, options = {}) {
    const threshold = options.threshold ?? DEFAULT_THRESHOLD;

    notifyProgress(options, "preparing image", null);
    const canvas = await prepareImage(imageSource, options.maxSide || 1600);
    // JPEG keeps message size down vs PNG for full-tab crops.
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);

    notifyProgress(options, "starting OCR", null);
    // Keep the UI honest while the offscreen worker boots / recognizes
    // (sendMessage is one-shot — we cannot stream real % from Tesseract).
    const bootHint = setTimeout(() => {
      notifyProgress(options, "loading OCR model", null);
    }, 1200);
    let res;
    try {
      res = await chrome.runtime.sendMessage({
        type: "pvh-ocr-recognize",
        dataUrl
      });
    } finally {
      clearTimeout(bootHint);
    }

    if (!res?.ok) {
      throw new Error(res?.error || "OCR recognition failed.");
    }

    const raw = res.result || {};
    const words = wordsFromRaw(raw.words, threshold);
    notifyProgress(options, "recognizing text", 1);
    return {
      text: (raw.text || "").trim(),
      confidence: Number(raw.confidence) || 0,
      words,
      highlightedHtml: buildHighlightedHtml(words, raw.text, threshold),
      threshold
    };
  }

  root.PvhOcrEngine = { DEFAULT_THRESHOLD, recognize };
})(typeof globalThis !== "undefined" ? globalThis : self);
