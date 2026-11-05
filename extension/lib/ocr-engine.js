/**
 * OCR client — recognition runs in the extension OCR host page so
 * Tesseract Workers are not blocked by the host page origin / CSP
 * (e.g. https://xd.pvhmc.org).
 *
 * English documents only. Images are sent to the service worker as data
 * URLs (not written from content scripts into chrome.storage.session).
 */
(function (root) {
  const DEFAULT_THRESHOLD = 70;
  /** Soft floor for the short side before OCR (helps 1× UI snips). */
  const MIN_SHORT_SIDE = 900;
  /** Hard cap on the long side after any upscale. */
  const MAX_LONG_SIDE = 2000;

  /**
   * Prepare a snip for English Tesseract: optional upscale for small crops,
   * white matte, grayscale. Skip invert — Tesseract retries that itself.
   */
  async function prepareImage(sourceCanvasOrUrl, maxSide = MAX_LONG_SIDE) {
    const img = await loadImage(sourceCanvasOrUrl);
    const maxDim = Math.max(img.width, img.height);
    const minDim = Math.min(img.width, img.height);

    let scale = 1;
    if (minDim > 0 && minDim < MIN_SHORT_SIDE) {
      scale = Math.min(2.5, MIN_SHORT_SIDE / minDim);
    }
    const cap = Math.min(maxSide, MAX_LONG_SIDE);
    if (maxDim * scale > cap) {
      scale = cap / maxDim;
    }

    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);

    // Grayscale — reduces chroma noise from UI screenshots.
    try {
      const imageData = ctx.getImageData(0, 0, w, h);
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
        d[i] = g;
        d[i + 1] = g;
        d[i + 2] = g;
      }
      ctx.putImageData(imageData, 0, 0);
    } catch {
      /* tainted canvas — skip grayscale */
    }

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
    const canvas = await prepareImage(imageSource, options.maxSide || MAX_LONG_SIDE);
    // Slightly higher quality for small snips after upscale.
    const dataUrl = canvas.toDataURL("image/jpeg", 0.94);

    notifyProgress(options, "starting OCR", null);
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

  root.PvhOcrEngine = {
    DEFAULT_THRESHOLD,
    LANGUAGE: "eng",
    LANGUAGE_LABEL: "English",
    recognize
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
