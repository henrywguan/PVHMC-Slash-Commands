/**
 * OCR client — recognition runs in the extension OCR host page so
 * Workers/Wasm are not blocked by the host page origin / CSP.
 *
 * English documents. Preprocess profiles:
 *   auto         — document path; handwriting retry if print confidence is low
 *   document     — print-friendly (soft stretch / deskew only when needed)
 *   handwriting  — ruled-line removal, adaptive threshold, line crops
 *
 * Always hands off lossless PNG (never JPEG) to the OCR host.
 */
(function (root) {
  const DEFAULT_THRESHOLD = 70;
  /** Fallback short-side target when capital height cannot be estimated. */
  const MIN_SHORT_SIDE = 1100;
  const MAX_LONG_SIDE = 2400;
  const HANDWRITING_MIN_SHORT = 1200;
  const BORDER_PX = 16;
  /** Cap print upscale — beyond ~3×, blur/halos split letters (e.g. "M edical"). */
  const MAX_PRINT_SCALE = 3;
  /** Slightly higher ceiling for intake-label retry when the first pass already hit 3×. */
  const MAX_PRINT_SCALE_RETRY = 4;
  /** Ideal capital-letter height for Tesseract / PP-OCR on print UI. */
  const TARGET_CAPITAL_PX = 36;
  /** Soft intake labels used to decide whether a print snip needs a second pass. */
  const INTAKE_LABEL_HINTS = [
    { id: "date", re: /\bdat(?:\s*e)?\s*:/i },
    { id: "name", re: /\bnam(?:\s*e)?\s*:/i },
    { id: "organization", re: /\b(?:name\s+of\s+)?org(?:\s*ani[sz]ation)?\s*:/i },
    { id: "officePhone", re: /\b(?:office\s+)?ph(?:\s*one)?\s*:/i },
    { id: "cell", re: /\bcel(?:\s*l)?\s*:/i },
    { id: "email", re: /\bem\s*ail\s*:|\be-?mail\s*:/i },
    { id: "officeManager", re: /\b(?:office\s+)?man(?:\s*ager)?\s*:/i },
    { id: "sponsor", re: /\b(?:pvhmc\s+)?spons(?:\s*or)?\s*:/i },
    { id: "specialty", re: /\b(?:special(?:ty|ity)|sp\s*lty|splty)\s*:/i }
  ];

  function loadImage(src) {
    if (src instanceof HTMLCanvasElement) return Promise.resolve(src);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function canvasToPngDataUrl(canvas) {
    return canvas.toDataURL("image/png");
  }

  /**
   * Chrome / Word red spellcheck squiggles confuse OCR — but so does wiping
   * legitimate red body text (email banners, alert copy). Only remove thin,
   * short-height red connected components (underline strokes), never tall
   * glyph-sized red ink.
   */
  function isReddishSpellPixel(r, g, b) {
    return r > 140 && r > g + 25 && r > b + 25 && g < 190 && b < 190;
  }

  function scrubSpellcheckUnderlines(imageData) {
    const d = imageData.data;
    const w = imageData.width;
    const h = imageData.height;
    if (!w || !h) return;

    const red = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (isReddishSpellPixel(d[i], d[i + 1], d[i + 2])) {
          red[y * w + x] = 1;
        }
      }
    }

    const seen = new Uint8Array(w * h);
    const stack = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const start = y * w + x;
        if (!red[start] || seen[start]) continue;

        // Flood-fill this red component; track bbox + member pixels.
        stack.length = 0;
        stack.push(start);
        seen[start] = 1;
        let minX = x;
        let maxX = x;
        let minY = y;
        let maxY = y;
        const members = [];
        while (stack.length) {
          const p = stack.pop();
          members.push(p);
          const px = p % w;
          const py = (p / w) | 0;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
          const neighbors = [p - 1, p + 1, p - w, p + w];
          for (const n of neighbors) {
            if (n < 0 || n >= red.length) continue;
            if (!red[n] || seen[n]) continue;
            // Stay 4-connected within image row bounds for L/R.
            const nx = n % w;
            const ny = (n / w) | 0;
            if (Math.abs(nx - px) + Math.abs(ny - py) !== 1) continue;
            seen[n] = 1;
            stack.push(n);
          }
        }

        const boxH = maxY - minY + 1;
        const boxW = maxX - minX + 1;
        // Spellcheck squiggles: short (≤4px) and wider than tall. Red
        // alert/body text forms taller components — leave those alone.
        const isUnderline = boxH <= 4 && boxW >= 6 && boxW >= boxH * 2;
        if (!isUnderline) continue;
        for (const p of members) {
          const i = p * 4;
          d[i] = 255;
          d[i + 1] = 255;
          d[i + 2] = 255;
        }
      }
    }
  }

  /**
   * Crisp upscale for screenshots. High-quality smoothing on small UI text
   * creates halos that OCR reads as spaces inside words ("M edical").
   */
  function toGrayCanvas(img, scale, maxSide, { crisp = true } = {}) {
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
    // Nearest-neighbor keeps glyph edges hard for print UI; smooth only for HW.
    ctx.imageSmoothingEnabled = !crisp;
    if (!crisp) ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    scrubSpellcheckUnderlines(imageData);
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

  /**
   * High-contrast ink-on-white UI / Word paste — never run handwriting path.
   * After grayscale, colored alert text (red/blue) still lands as dark/mid ink.
   */
  function looksLikePrintedDocument(imageData) {
    const d = imageData.data;
    const n = d.length / 4;
    if (n < 100) return false;
    let white = 0;
    let dark = 0;
    let mid = 0;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i];
      if (v >= 230) white++;
      else if (v <= 110) dark++;
      else mid++;
    }
    const whiteR = white / n;
    const darkR = dark / n;
    const midR = mid / n;
    return whiteR > 0.6 && darkR > 0.01 && darkR < 0.35 && midR < 0.28;
  }

  /**
   * Median ink-band height ≈ capital/line height. Used to scale print snips
   * to ~TARGET_CAPITAL_PX instead of a blunt short-side floor.
   */
  function estimateCapitalHeight(imageData, w, h) {
    const d = imageData.data;
    const proj = new Float64Array(h);
    for (let y = 0; y < h; y++) {
      let ink = 0;
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4] < 200) ink++;
      }
      proj[y] = ink;
    }
    let maxInk = 0;
    for (let y = 0; y < h; y++) if (proj[y] > maxInk) maxInk = proj[y];
    if (maxInk < 3) return 0;
    const thresh = Math.max(2, maxInk * 0.12);
    const heights = [];
    let start = null;
    for (let y = 0; y < h; y++) {
      const active = proj[y] >= thresh;
      if (active && start == null) start = y;
      if (!active && start != null) {
        const hh = y - start;
        if (hh >= 4 && hh <= h * 0.45) heights.push(hh);
        start = null;
      }
    }
    if (start != null) {
      const hh = h - start;
      if (hh >= 4 && hh <= h * 0.45) heights.push(hh);
    }
    if (!heights.length) return 0;
    heights.sort((a, b) => a - b);
    return heights[Math.floor(heights.length / 2)] || 0;
  }

  function countIntakeLabels(text) {
    const s = String(text || "");
    let n = 0;
    for (const hint of INTAKE_LABEL_HINTS) {
      if (hint.re.test(s)) n++;
    }
    return n;
  }

  function resultQualityScore(result) {
    const text = (result?.text || "").trim();
    if (!text) return -1;
    const lines = text.split(/\n/).filter((l) => l.trim()).length;
    const words = result?.words || [];
    const conf = words.length
      ? words.reduce((a, w) => a + (Number(w.confidence) || 0), 0) / words.length
      : Number(result?.confidence) || 0;
    const spaced = countSpacedLetterArtifacts(text);
    const labels = countIntakeLabels(text);
    const chars = text.replace(/\s+/g, "").length;
    return (
      conf + lines * 6 + labels * 10 + Math.min(40, chars / 8) - spaced * 18
    );
  }

  /** Soft metric: already high-contrast document → skip stretch. */
  function needsContrastStretch(imageData) {
    const d = imageData.data;
    const hist = new Uint32Array(256);
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) hist[d[i]]++;
    let cum = 0;
    let lo = 0;
    let hi = 255;
    for (let i = 0; i < 256; i++) {
      cum += hist[i];
      if (cum >= n * 0.05) {
        lo = i;
        break;
      }
    }
    cum = 0;
    for (let i = 255; i >= 0; i--) {
      cum += hist[i];
      if (cum >= n * 0.05) {
        hi = i;
        break;
      }
    }
    return hi - lo < 140;
  }

  function contrastStretch(imageData, loPct = 0.02, hiPct = 0.98) {
    const d = imageData.data;
    const hist = new Uint32Array(256);
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) hist[d[i]]++;

    let cum = 0;
    let lo = 0;
    let hi = 255;
    for (let i = 0; i < 256; i++) {
      cum += hist[i];
      if (cum >= n * loPct) {
        lo = i;
        break;
      }
    }
    cum = 0;
    for (let i = 255; i >= 0; i--) {
      cum += hist[i];
      if (cum >= n * (1 - hiPct)) {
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

    let ink = 0;
    for (let i = 0; i < gray.length; i++) if (gray[i] < 210) ink++;
    // Sparse UI snips: deskew is unreliable — skip.
    if (ink < tw * th * 0.02) return 0;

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
          if (v > 210) continue;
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
    return Math.abs(bestAngle) < 0.5 ? 0 : bestAngle;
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

  /** Tesseract prefers a modest white margin around the text block. */
  function addWhiteBorder(canvas, border = BORDER_PX) {
    if (!border) return canvas;
    const out = document.createElement("canvas");
    out.width = canvas.width + border * 2;
    out.height = canvas.height + border * 2;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, border, border);
    return out;
  }

  /**
   * Remove long horizontal ruled lines (notebook paper) via row ink density.
   */
  function removeRuledLines(imageData, w, h) {
    const d = imageData.data;
    const rowInk = new Float64Array(h);
    for (let y = 0; y < h; y++) {
      let ink = 0;
      let runs = 0;
      let inRun = false;
      for (let x = 0; x < w; x++) {
        const v = d[(y * w + x) * 4];
        if (v < 170) {
          ink++;
          if (!inRun) {
            runs++;
            inRun = true;
          }
        } else inRun = false;
      }
      // Ruled line: spans most of the width but few separate strokes.
      if (ink > w * 0.55 && runs <= 6) rowInk[y] = 1;
    }
    for (let y = 0; y < h; y++) {
      if (!rowInk[y]) continue;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
      }
    }
  }

  /**
   * Local adaptive threshold (integral-image mean). Helps pencil / uneven notes.
   */
  function adaptiveThreshold(imageData, w, h, blockSize = 25, C = 7) {
    const d = imageData.data;
    const gray = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) gray[p] = d[i];

    const integral = new Float64Array((w + 1) * (h + 1));
    for (let y = 1; y <= h; y++) {
      let rowSum = 0;
      for (let x = 1; x <= w; x++) {
        rowSum += gray[(y - 1) * w + (x - 1)];
        integral[y * (w + 1) + x] =
          integral[(y - 1) * (w + 1) + x] + rowSum;
      }
    }

    const half = Math.max(1, (blockSize / 2) | 0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - half);
        const y0 = Math.max(0, y - half);
        const x1 = Math.min(w - 1, x + half);
        const y1 = Math.min(h - 1, y + half);
        const count = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          integral[(y1 + 1) * (w + 1) + (x1 + 1)] -
          integral[y0 * (w + 1) + (x1 + 1)] -
          integral[(y1 + 1) * (w + 1) + x0] +
          integral[y0 * (w + 1) + x0];
        const mean = sum / count;
        const v = gray[y * w + x] < mean - C ? 0 : 255;
        const i = (y * w + x) * 4;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
      }
    }
  }

  /**
   * Light morphological close on dark strokes (reconnect thin handwriting).
   */
  function dilateDarkStrokes(imageData, w, h) {
    const d = imageData.data;
    const src = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) src[p] = d[i];
    const out = new Uint8Array(src);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let min = 255;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const v = src[(y + dy) * w + (x + dx)];
            if (v < min) min = v;
          }
        }
        out[y * w + x] = min;
      }
    }
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      d[i] = out[p];
      d[i + 1] = out[p];
      d[i + 2] = out[p];
    }
  }

  /** Horizontal projection → line band crops (reading order). */
  function segmentLineCanvases(canvas) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const w = canvas.width;
    const h = canvas.height;
    if (h < 40 || w < 40) return [];
    const { data } = ctx.getImageData(0, 0, w, h);
    const proj = new Float64Array(h);
    for (let y = 0; y < h; y++) {
      let ink = 0;
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4] < 200) ink++;
      }
      proj[y] = ink;
    }
    let maxInk = 0;
    for (let y = 0; y < h; y++) if (proj[y] > maxInk) maxInk = proj[y];
    const thresh = Math.max(3, maxInk * 0.08);

    const bands = [];
    let start = null;
    for (let y = 0; y < h; y++) {
      const active = proj[y] >= thresh;
      if (active && start == null) start = y;
      if (!active && start != null) {
        bands.push([start, y - 1]);
        start = null;
      }
    }
    if (start != null) bands.push([start, h - 1]);

    // Merge tiny gaps (dotted i / accents).
    const merged = [];
    for (const band of bands) {
      if (!merged.length) {
        merged.push(band);
        continue;
      }
      const prev = merged[merged.length - 1];
      if (band[0] - prev[1] <= 4) prev[1] = band[1];
      else merged.push(band);
    }

    const pad = 6;
    const lines = [];
    for (const [y0raw, y1raw] of merged) {
      const y0 = Math.max(0, y0raw - pad);
      const y1 = Math.min(h - 1, y1raw + pad);
      const ch = y1 - y0 + 1;
      if (ch < 10) continue;
      // Skip near-full-page single band (not useful).
      if (merged.length === 1 && ch > h * 0.85) continue;
      const line = document.createElement("canvas");
      line.width = w;
      line.height = ch;
      const lctx = line.getContext("2d");
      lctx.fillStyle = "#fff";
      lctx.fillRect(0, 0, w, ch);
      lctx.drawImage(canvas, 0, y0, w, ch, 0, 0, w, ch);
      lines.push(addWhiteBorder(line, 8));
    }
    return lines.length >= 2 ? lines : [];
  }

  function resolveProfile(requested) {
    if (requested === "document" || requested === "handwriting") return requested;
    return "auto";
  }

  async function readProfilePref() {
    try {
      const data = await chrome.storage.local.get("settings");
      return resolveProfile(data?.settings?.ocrProfile);
    } catch {
      return "auto";
    }
  }

  /**
   * @param {string|HTMLCanvasElement} sourceCanvasOrUrl
   * @param {{
   *   maxSide?: number,
   *   profile?: 'auto'|'document'|'handwriting',
   *   forceHandwriting?: boolean,
   *   scaleBoost?: number,
   *   allowExtraScale?: boolean
   * }} [opts]
   */
  async function prepareImage(sourceCanvasOrUrl, opts = {}) {
    const img = await loadImage(sourceCanvasOrUrl);
    const profile = resolveProfile(opts.profile || "auto");
    const handwriting =
      profile === "handwriting" ||
      (profile === "auto" && opts.forceHandwriting === true);
    const maxSide = opts.maxSide || MAX_LONG_SIDE;
    const minTarget = handwriting ? HANDWRITING_MIN_SHORT : MIN_SHORT_SIDE;
    const scaleBoost = Number(opts.scaleBoost) > 0 ? Number(opts.scaleBoost) : 1;
    const scaleCap = opts.allowExtraScale ? MAX_PRINT_SCALE_RETRY : MAX_PRINT_SCALE;

    let scale = 1;
    if (handwriting) {
      const minDim = Math.min(img.width, img.height);
      if (minDim > 0 && minDim < minTarget) {
        scale = Math.min(3, minTarget / minDim);
      }
    } else {
      // Probe at native size for capital height, then scale toward ~36px caps.
      const probe = toGrayCanvas(img, 1, maxSide, { crisp: true });
      const capH = estimateCapitalHeight(probe.imageData, probe.w, probe.h);
      if (capH > 0) {
        scale = Math.min(scaleCap, Math.max(1, TARGET_CAPITAL_PX / capH));
      } else {
        const minDim = Math.min(img.width, img.height);
        if (minDim > 0 && minDim < minTarget) {
          scale = Math.min(scaleCap, minTarget / minDim);
        }
      }
      if (scaleBoost !== 1) {
        scale = Math.min(scaleCap, Math.max(1, scale * scaleBoost));
      }
    }

    let { canvas, imageData, w, h } = toGrayCanvas(img, scale, maxSide, {
      crisp: !handwriting
    });
    const printed = !handwriting && looksLikePrintedDocument(imageData);

    if (handwriting) {
      removeRuledLines(imageData, w, h);
      // Mild stretch only when muddy, then adaptive binarize.
      if (needsContrastStretch(imageData)) contrastStretch(imageData, 0.01, 0.99);
      adaptiveThreshold(imageData, w, h, 25, 7);
      dilateDarkStrokes(imageData, w, h);
    } else if (!printed && needsContrastStretch(imageData)) {
      // Clean Word/UI pastes are already high contrast — stretching harms them.
      contrastStretch(imageData, 0.02, 0.98);
    }

    canvas.getContext("2d").putImageData(imageData, 0, 0);

    if (!handwriting && !printed) {
      const angle = estimateSkewDegrees(imageData, w, h);
      if (angle) canvas = rotateCanvas(canvas, -angle);
    }

    canvas = trimBorders(canvas);
    canvas = addWhiteBorder(canvas, BORDER_PX);

    // Line crops help handwriting; for print forms prefer full-page OCR.
    const lineCanvases = handwriting ? segmentLineCanvases(canvas) : [];
    return {
      canvas,
      dataUrl: canvasToPngDataUrl(canvas),
      lines: lineCanvases.map(canvasToPngDataUrl),
      profile: handwriting
        ? "handwriting"
        : profile === "document"
          ? "document"
          : "auto",
      handwriting,
      printed
    };
  }

  /**
   * Repair common print-OCR letter / mid-word splits:
   *   "M edel" → "Medel", "docum ent" → "document", "Nam e" → "Name"
   * Also collapses runs of single letters ("A B C" → "ABC").
   *
   * Carefully avoids false merges such as "Thank you" → "Thankyou"
   * (old bug: last letter of Thank + "you").
   */
  function repairSpacedLetters(text) {
    // Right-hand tokens that must never be glued onto the previous word.
    const stop = new Set([
      "a",
      "an",
      "am",
      "as",
      "at",
      "be",
      "by",
      "do",
      "he",
      "if",
      "in",
      "is",
      "it",
      "me",
      "my",
      "no",
      "of",
      "on",
      "or",
      "so",
      "to",
      "up",
      "us",
      "we",
      "all",
      "and",
      "any",
      "are",
      "but",
      "can",
      "did",
      "for",
      "get",
      "got",
      "had",
      "has",
      "her",
      "him",
      "his",
      "how",
      "its",
      "let",
      "may",
      "not",
      "now",
      "off",
      "our",
      "out",
      "own",
      "per",
      "she",
      "the",
      "too",
      "was",
      "who",
      "why",
      "you",
      "your",
      "from",
      "have",
      "here",
      "into",
      "just",
      "like",
      "more",
      "most",
      "only",
      "over",
      "some",
      "such",
      "than",
      "that",
      "them",
      "then",
      "they",
      "this",
      "upon",
      "very",
      "were",
      "what",
      "when",
      "with",
      "also",
      "been",
      "both",
      "each",
      "else",
      "even",
      "ever",
      "does",
      "done",
      "down",
      "md",
      "dr",
      "mr",
      "ms",
      "mrs"
    ]);
    // Left-hand whole words that should not absorb a following token.
    const leftKeep = new Set([
      "thank",
      "thanks",
      "please",
      "dear",
      "hello",
      "hi",
      "good",
      "best",
      "regards",
      "sincerely",
      "from",
      "body",
      "subject",
      "re",
      "attn",
      "cc",
      "office",
      "supply",
      "chain",
      "director",
      "manager",
      "scanner",
      "printer",
      "quality",
      "request",
      "service",
      "current",
      "difficult",
      "producing",
      "michelle"
    ]);
    // Common OCR mid-word right fragments (docum|ent, qual|ity, etc.).
    const suffixFrag = new Set([
      "ent",
      "ant",
      "ance",
      "ence",
      "ing",
      "ion",
      "tion",
      "sion",
      "ment",
      "ness",
      "able",
      "ible",
      "ful",
      "less",
      "ous",
      "ive",
      "ized",
      "ised",
      "ally",
      "ially",
      "ity",
      "ty",
      "ly",
      "ed",
      "er",
      "ers",
      "est",
      "al",
      "ial",
      "ic",
      "ical",
      "ics",
      "ary",
      "ory",
      "ure",
      "age",
      "ish",
      "ist",
      "ism",
      "ator",
      "acy",
      "ade",
      "ase",
      "ate",
      "ite",
      "ute",
      "ude",
      "ule",
      "um",
      "us",
      "el",
      "il",
      "ol",
      "ul",
      "ice",
      "ace"
    ]);

    function shouldMerge(left, right) {
      const L = String(left || "");
      const R = String(right || "");
      if (!L || !R) return false;
      const l = L.toLowerCase();
      const r = R.toLowerCase();
      // Either side a common whole word → keep the space ("is poor", "Thank you").
      if (stop.has(r) || stop.has(l)) return false;
      if (leftKeep.has(l) || leftKeep.has(r)) return false;
      // Never glue onto a following Capitalized word ("A Tint").
      if (/^[A-ZÀ-Ÿ]/.test(R) && R.length > 1) return false;
      return true;
    }

    function looksLikeSuffixFragment(right) {
      const r = String(right || "").toLowerCase();
      if (suffixFrag.has(r)) return true;
      return /^(u?ment|ation|ition|sion|ence|ance|ility|ally|ical|ency|ingly|edly|est|ers)$/i.test(
        r
      );
    }

    function repairLine(line) {
      let s = String(line || "").replace(
        /[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g,
        " "
      );

      // Multi-pass: "doc um ent" may need more than one merge.
      for (let pass = 0; pass < 3; pass++) {
        const prev = s;

        // "Nam e" / "Dat e" — short left + single trailing letter
        s = s.replace(/\b([A-Za-zÀ-ÿ]{2,4}) ([a-zà-ÿ])\b/g, (m, a, b) =>
          shouldMerge(a, b) ? a + b : m
        );

        // "M edel" / "M edical" — ONLY when the single letter is uppercase.
        // Lowercase single+word caused "Thank you" → "Thankyou" via "k you".
        s = s.replace(/\b([A-ZÀ-Ÿ]) ([a-zà-ÿ]{2,})\b/g, (m, a, b) =>
          shouldMerge(a, b) ? a + b : m
        );

        // "Sp lty" / "Em ail" — two-letter left + lowercase continuation
        s = s.replace(/\b([A-Za-zÀ-ÿ]{2}) ([a-zà-ÿ]{2,})\b/g, (m, a, b) =>
          shouldMerge(a, b) ? a + b : m
        );

        // Mid-word splits: "docum ent", "qual ity", "serv ice", "doc ument"
        s = s.replace(/\b([a-zà-ÿ]{3,}) ([a-zà-ÿ]{2,5})\b/g, (m, a, b) => {
          if (!shouldMerge(a, b)) return m;
          if (looksLikeSuffixFragment(b)) return a + b;
          // Short stump (2–3) after a longer stem — often OCR glyph gap.
          if (b.length <= 3 && a.length >= 4) return a + b;
          return m;
        });

        if (s === prev) break;
      }

      const tokens = s.split(/\s+/).filter(Boolean);
      if (tokens.length < 2) return s;
      const out = [];
      let buf = [];
      const flush = () => {
        if (!buf.length) return;
        if (buf.length >= 2 && buf.every((t) => /^[A-Za-zÀ-ÿ]$/i.test(t))) {
          out.push(buf.join(""));
        } else {
          out.push(...buf);
        }
        buf = [];
      };
      for (const t of tokens) {
        if (/^[A-Za-zÀ-ÿ]$/i.test(t)) buf.push(t);
        else {
          flush();
          out.push(t);
        }
      }
      flush();
      return out.join(" ");
    }

    return String(text || "")
      .split("\n")
      .map(repairLine)
      .join("\n");
  }

  function countSpacedLetterArtifacts(text) {
    const s = String(text || "");
    const singles = s.match(/\b(?:[A-Za-zÀ-ÿ]\s+){2,}[A-Za-zÀ-ÿ]\b/g);
    // Mid-word gaps only when they look like splits ("M edel", "docum ent"),
    // not ordinary pairs ("is poor", "to read").
    let mid = 0;
    const re = /\b([A-Za-zÀ-ÿ]+)\s+([a-zà-ÿ]{2,5})\b/g;
    let m;
    while ((m = re.exec(s))) {
      const a = m[1];
      const b = m[2].toLowerCase();
      if (/^[A-ZÀ-Ÿ]$/.test(a)) {
        mid++;
        continue;
      }
      if (
        a.length >= 3 &&
        /^(ent|ant|ing|ion|tion|sion|ment|ness|ity|ty|ly|ed|er|ers|al|ic|ical|ous|ive|ure|age|ice|ace|ument)$/i.test(
          b
        )
      ) {
        mid++;
      }
    }
    return (singles ? singles.length : 0) + mid;
  }

  function repairSpacedWordList(words) {
    const out = [];
    let buf = [];
    const flush = () => {
      if (!buf.length) return;
      if (
        buf.length >= 2 &&
        buf.every((w) => /^[A-Za-zÀ-ÿ]$/i.test(String(w.text || "").trim()))
      ) {
        const conf =
          buf.reduce((a, w) => a + (Number(w.confidence) || 0), 0) / buf.length;
        out.push({
          text: buf.map((w) => w.text).join(""),
          confidence: conf,
          low: buf.some((w) => w.low),
          bbox: buf[0].bbox || null
        });
      } else {
        out.push(...buf);
      }
      buf = [];
    };
    for (const w of words || []) {
      const t = String(w.text || "").trim();
      if (/^[A-Za-zÀ-ÿ]$/i.test(t)) buf.push({ ...w, text: t });
      else {
        flush();
        out.push(w);
      }
    }
    flush();
    return out;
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

  function meanConfidence(result) {
    const words = result?.words || [];
    if (!words.length) return Number(result?.confidence) || 0;
    return (
      words.reduce((a, w) => a + (Number(w.confidence) || 0), 0) /
      words.length
    );
  }

  async function callHost(payload) {
    const res = await chrome.runtime.sendMessage({
      type: "pvh-ocr-recognize",
      ...payload
    });
    if (!res?.ok) {
      throw new Error(res?.error || "OCR recognition failed.");
    }
    return res.result || {};
  }

  async function recognize(imageSource, options = {}) {
    const threshold = options.threshold ?? DEFAULT_THRESHOLD;
    const profile = resolveProfile(
      options.profile || (await readProfilePref())
    );

    notifyProgress(options, "preparing image", null);
    let prepared = await prepareImage(imageSource, {
      maxSide: options.maxSide || MAX_LONG_SIDE,
      profile
    });

    notifyProgress(options, "starting OCR", null);
    const bootHint = setTimeout(() => {
      notifyProgress(options, "loading OCR model", null);
    }, 1200);

    let raw;
    try {
      raw = await callHost({
        dataUrl: prepared.dataUrl,
        lines: prepared.lines,
        profile: prepared.profile,
        handwriting: prepared.handwriting,
        printed: prepared.printed,
        dualVote: !!prepared.printed
      });

      // Printed intake forms: if too few labels came back, retry at a higher
      // capital-height scale and force a Tesseract page pass.
      if (
        prepared.printed &&
        countIntakeLabels(raw?.text || "") < 4
      ) {
        notifyProgress(options, "retrying OCR (intake labels)", null);
        const boosted = await prepareImage(imageSource, {
          maxSide: options.maxSide || MAX_LONG_SIDE,
          profile: profile === "handwriting" ? "document" : profile,
          scaleBoost: 1.4,
          allowExtraScale: true
        });
        const retry = await callHost({
          dataUrl: boosted.dataUrl,
          lines: boosted.lines,
          profile: boosted.profile,
          handwriting: false,
          printed: true,
          dualVote: true,
          preferEngine: "tesseract"
        });
        if (resultQualityScore(retry) > resultQualityScore(raw)) {
          raw = retry;
          prepared = boosted;
        }
      }

      // Auto handwriting retry ONLY when the snip does not look like printed UI.
      // Falling back to TrOCR/adaptive threshold on Word pastes splits letters
      // and drops whole lines (Date/Name/Email missing, "M edical", etc.).
      // Never replace a usable print-engine transcript with TrOCR — the
      // handwritten model invents fluent nonsense on UI screenshots.
      if (
        profile === "auto" &&
        !prepared.handwriting &&
        !prepared.printed &&
        meanConfidence(raw) < 55
      ) {
        notifyProgress(options, "preparing image", null);
        const hwPrepared = await prepareImage(imageSource, {
          maxSide: options.maxSide || MAX_LONG_SIDE,
          profile: "handwriting",
          forceHandwriting: true
        });
        notifyProgress(options, "recognizing text", 0.4);
        const hw = await callHost({
          dataUrl: hwPrepared.dataUrl,
          lines: hwPrepared.lines,
          profile: "handwriting",
          handwriting: true
        });
        const rawTextLen = (raw?.text || "").replace(/\s+/g, "").length;
        const trocrOverwrite =
          (hw?.engine || "") === "trocr" && rawTextLen >= 12;
        if (
          !trocrOverwrite &&
          resultQualityScore(hw) > resultQualityScore(raw)
        ) {
          raw = hw;
          prepared = hwPrepared;
        }
      }
    } finally {
      clearTimeout(bootHint);
    }

    const rawText = (raw.text || "").trim();
    const repairedText = repairSpacedLetters(rawText);
    let words = repairSpacedWordList(wordsFromRaw(raw.words, threshold));
    if (
      countSpacedLetterArtifacts(rawText) > 0 &&
      repairedText &&
      repairedText !== rawText
    ) {
      // Rebuild highlight tokens from repaired lines when glyph-splitting was bad.
      words = repairedText
        .split(/\s+/)
        .filter(Boolean)
        .map((text) => ({
          text,
          confidence: Number(raw.confidence) || 70,
          low: (Number(raw.confidence) || 70) < threshold,
          bbox: null
        }));
    }
    notifyProgress(options, "recognizing text", 1);
    return {
      text: repairedText,
      confidence: Number(raw.confidence) || 0,
      words,
      highlightedHtml: buildHighlightedHtml(words, repairedText, threshold),
      threshold,
      engine: raw.engine || null,
      profile: prepared.profile
    };
  }

  root.PvhOcrEngine = {
    DEFAULT_THRESHOLD,
    LANGUAGE: "eng",
    LANGUAGE_LABEL: "English",
    prepareImage,
    recognize,
    repairSpacedLetters
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
