/**
 * Local Tesseract.js OCR (fully offline; vendor files under ocr/vendor).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PvhOcrEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function () {
  let workerPromise = null;
  const DEFAULT_THRESHOLD = 70;

  function extensionUrl(path) {
    return chrome.runtime.getURL(path);
  }

  async function loadTesseractScript() {
    if (globalThis.Tesseract) return globalThis.Tesseract;
    // Load into the content-script isolated world (DOM <script> would hit page world).
    const code = await fetch(extensionUrl("ocr/vendor/tesseract.min.js")).then(
      (r) => {
        if (!r.ok) throw new Error("Failed to fetch tesseract.min.js");
        return r.text();
      }
    );
    (0, eval)(code);
    if (!globalThis.Tesseract) throw new Error("Tesseract global missing");
    return globalThis.Tesseract;
  }

  async function getWorker(onProgress) {
    if (workerPromise) return workerPromise;
    workerPromise = (async () => {
      const Tesseract = await loadTesseractScript();
      const worker = await Tesseract.createWorker("eng", 1, {
        workerPath: extensionUrl("ocr/vendor/worker.min.js"),
        corePath: extensionUrl("ocr/vendor/"),
        langPath: extensionUrl("ocr/vendor/lang"),
        logger: (m) => {
          if (typeof onProgress === "function") onProgress(m);
        }
      });
      return worker;
    })();
    try {
      return await workerPromise;
    } catch (err) {
      workerPromise = null;
      throw err;
    }
  }

  /**
   * Downscale large images for speed while keeping form text readable.
   */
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

  function wordsFromResult(result, threshold) {
    const words = [];
    const rawWords = result?.data?.words || [];
    rawWords.forEach((w) => {
      const text = (w.text || "").trim();
      if (!text) return;
      words.push({
        text,
        confidence: Number(w.confidence) || 0,
        low: (Number(w.confidence) || 0) < threshold,
        bbox: w.bbox || null
      });
    });
    return words;
  }

  /**
   * Build HTML transcript with low-confidence words wrapped for highlighting.
   */
  function buildHighlightedHtml(result, threshold = DEFAULT_THRESHOLD) {
    const words = result?.data?.words || [];
    if (!words.length) {
      return escapeHtml(result?.data?.text || "").replace(/\n/g, "<br>");
    }

    // Reconstruct roughly in reading order with spaces/newlines from bbox gaps.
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
      if (conf < threshold) {
        html += `<mark class="ocr-low" title="Confidence ${Math.round(
          conf
        )}%">${safe}</mark>`;
      } else {
        html += safe;
      }
      prev = w;
    });
    return html;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function recognize(imageSource, options = {}) {
    const threshold = options.threshold ?? DEFAULT_THRESHOLD;
    const canvas = await prepareImage(imageSource, options.maxSide || 1600);
    const worker = await getWorker(options.onProgress);
    const result = await worker.recognize(canvas);
    return {
      text: (result?.data?.text || "").trim(),
      confidence: Number(result?.data?.confidence) || 0,
      words: wordsFromResult(result, threshold),
      highlightedHtml: buildHighlightedHtml(result, threshold),
      threshold
    };
  }

  async function terminate() {
    if (!workerPromise) return;
    try {
      const worker = await workerPromise;
      await worker.terminate();
    } catch {
      /* ignore */
    }
    workerPromise = null;
  }

  return {
    DEFAULT_THRESHOLD,
    recognize,
    terminate,
    buildHighlightedHtml,
    prepareImage
  };
});
