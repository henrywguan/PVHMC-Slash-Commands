/**
 * OCR client — recognition runs in the extension OCR host page so
 * Tesseract Workers are not blocked by the host page origin / CSP
 * (e.g. https://xd.pvhmc.org).
 *
 * English documents only. Preprocess follows top-line OCR practice:
 * upscale small snips, grayscale, contrast stretch, deskew, border trim.
 * Do NOT pre-binarize — Tesseract’s internal thresholding handles that.
 */
(function (root) {
  const DEFAULT_THRESHOLD = 70;
  /** Soft floor for the short side before OCR (helps 1× UI snips). */
  const MIN_SHORT_SIDE = 900;
  /** Hard cap on the long side after any upscale. */
  const MAX_LONG_SIDE = 2000;

  function loadImage(src) {
    if (src instanceof HTMLCanvasElement) return Promise.resolve(src);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function toGrayCanvas(img, scale, maxSide) {
    const maxDim = Math.max(img.width, img.height);
    let s = scale;
    const cap = Math.min(maxSide, MAX_LONG_SIDE);
    if (maxDim * s > cap) s = cap / maxDim;

    const w = Math.max(1, Math.round(img.width * s));
    const h = Math.max(1, Math.round(img.height * s));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
      d[i] = g;
      d[i + 1] = g;
      d[i + 2] = g;
    }
    ctx.putImageData(imageData, 0, 0);
    return { canvas, ctx, imageData, w, h };
  }

  /** Percentile contrast stretch — common in production OCR pipelines. */
  function contrastStretch(imageData) {
    const d = imageData.data;
    const hist = new Uint32Array(256);
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) hist[d[i]]++;

    const loTarget = n * 0.02;
    const hiTarget = n * 0.98;
    let cum = 0;
    let lo = 0;
    let hi = 255;
    for (let i = 0; i < 256; i++) {
      cum += hist[i];
      if (cum >= loTarget) {
        lo = i;
        break;
      }
    }
    cum = 0;
    for (let i = 255; i >= 0; i--) {
      cum += hist[i];
      if (cum >= n * 0.02) {
        hi = i;
        break;
      }
    }
    if (hi <= lo + 8) return;
    const scale = 255 / (hi - lo);
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.max(0, Math.min(255, Math.round((d[i] - lo) * scale)));
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
  }

  /**
   * Estimate skew (°). Projection-profile method on a downsampled gray image.
   * Top OCR engines deskew before line segmentation; Tesseract accuracy drops
   * hard when lines are tilted.
   */
  function estimateSkewDegrees(imageData, w, h) {
    const targetW = Math.min(420, w);
    const scale = targetW / w;
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    const gray = new Uint8Array(tw * th);

    for (let y = 0; y < th; y++) {
      const sy = Math.min(h - 1, Math.floor(y / scale));
      for (let x = 0; x < tw; x++) {
        const sx = Math.min(w - 1, Math.floor(x / scale));
        gray[y * tw + x] = imageData.data[(sy * w + sx) * 4];
      }
    }

    let bestAngle = 0;
    let bestScore = -1;
    for (let a = -8; a <= 8 + 1e-6; a += 0.5) {
      const rad = (a * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const proj = new Float64Array(th);
      let count = 0;
      for (let y = 0; y < th; y++) {
        for (let x = 0; x < tw; x++) {
          const v = gray[y * tw + x];
          if (v > 210) continue; // ignore near-white matte
          const row = Math.round(y * cos + x * sin);
          if (row < 0 || row >= th) continue;
          proj[row] += 255 - v;
          count++;
        }
      }
      if (count < 40) continue;
      let mean = 0;
      for (let i = 0; i < th; i++) mean += proj[i];
      mean /= th;
      let varSum = 0;
      for (let i = 0; i < th; i++) {
        const d = proj[i] - mean;
        varSum += d * d;
      }
      if (varSum > bestScore) {
        bestScore = varSum;
        bestAngle = a;
      }
    }
    return Math.abs(bestAngle) < 0.4 ? 0 : bestAngle;
  }

  function rotateCanvas(sourceCanvas, degrees) {
    if (!degrees) return sourceCanvas;
    const rad = (degrees * Math.PI) / 180;
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const nw = Math.max(1, Math.ceil(w * cos + h * sin));
    const nh = Math.max(1, Math.ceil(w * sin + h * cos));
    const out = document.createElement("canvas");
    out.width = nw;
    out.height = nh;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, nw, nh);
    ctx.translate(nw / 2, nh / 2);
    ctx.rotate(rad);
    ctx.drawImage(sourceCanvas, -w / 2, -h / 2);
    return out;
  }

  /**
   * Trim near-uniform borders (dark UI chrome / scan margins). Large empty
   * borders confuse adaptive thresholding in production OCR stacks.
   */
  function trimBorders(canvas) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const w = canvas.width;
    const h = canvas.height;
    if (w < 40 || h < 40) return canvas;
    const { data } = ctx.getImageData(0, 0, w, h);
    const corners = [
      data[0],
      data[(w - 1) * 4],
      data[((h - 1) * w) * 4],
      data[((h - 1) * w + (w - 1)) * 4]
    ];
    const bg = (corners.reduce((a, b) => a + b, 0) / 4) | 0;
    const isContent = (x, y) => Math.abs(data[(y * w + x) * 4] - bg) > 22;

    let top = 0;
    let bottom = h - 1;
    let left = 0;
    let right = w - 1;
    scanTop: for (; top < h; top++) {
      for (let x = 0; x < w; x++) if (isContent(x, top)) break scanTop;
    }
    scanBottom: for (; bottom > top; bottom--) {
      for (let x = 0; x < w; x++) if (isContent(x, bottom)) break scanBottom;
    }
    scanLeft: for (; left < w; left++) {
      for (let y = top; y <= bottom; y++) if (isContent(left, y)) break scanLeft;
    }
    scanRight: for (; right > left; right--) {
      for (let y = top; y <= bottom; y++) if (isContent(right, y)) break scanRight;
    }

    const pad = 8;
    top = Math.max(0, top - pad);
    left = Math.max(0, left - pad);
    bottom = Math.min(h - 1, bottom + pad);
    right = Math.min(w - 1, right + pad);
    const cw = right - left + 1;
    const ch = bottom - top + 1;
    if (cw < 24 || ch < 24) return canvas;
    if (cw >= w - 4 && ch >= h - 4) return canvas;

    const out = document.createElement("canvas");
    out.width = cw;
    out.height = ch;
    const octx = out.getContext("2d");
    octx.fillStyle = "#fff";
    octx.fillRect(0, 0, cw, ch);
    octx.drawImage(canvas, left, top, cw, ch, 0, 0, cw, ch);
    return out;
  }

  /**
   * Prepare a snip for English Tesseract (production-style preprocess).
   * Skip invert and external binarize — Tesseract handles those internally.
   */
  async function prepareImage(sourceCanvasOrUrl, maxSide = MAX_LONG_SIDE) {
    const img = await loadImage(sourceCanvasOrUrl);
    const minDim = Math.min(img.width, img.height);

    let scale = 1;
    if (minDim > 0 && minDim < MIN_SHORT_SIDE) {
      scale = Math.min(2.5, MIN_SHORT_SIDE / minDim);
    }

    let { canvas, imageData, w, h } = toGrayCanvas(img, scale, maxSide);
    contrastStretch(imageData);
    canvas.getContext("2d").putImageData(imageData, 0, 0);

    const angle = estimateSkewDegrees(imageData, w, h);
    if (angle) {
      canvas = rotateCanvas(canvas, -angle);
    }
    canvas = trimBorders(canvas);
    return canvas;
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
