/**
 * On-device OCR host (extension page or offscreen).
 * Speaks the pvh-ocr port protocol with the service worker.
 *
 * Engines (Settings → OCR engine):
 *   auto      — PP-OCR primary; low-confidence / empty → Tesseract;
 *               handwriting profile can use TrOCR on line crops
 *   ppocr     — PP-OCR only (English int8 ONNX + ORT WASM)
 *   tesseract — Tesseract.js LSTM only (multi-PSM + optional line mode)
 *   trocr     — TrOCR handwritten (line crops; falls back to Tesseract)
 *
 * Runs in a normal chrome-extension:// document so Workers + Wasm work
 * without the offscreen BLOBS/WORKERS footguns.
 */
(() => {
  let tessWorkerPromise = null;
  let ppServicePromise = null;
  let trocrPromise = null;
  let activePort = null;
  let activeJobId = null;
  let jobEpoch = 0;
  /** @type {'auto'|'ppocr'|'tesseract'|'trocr'|null} */
  let resolvedEngine = null;
  const TESS_PSM_CANDIDATES = [6, 4, 3, 11];
  const PP_MIN_CONFIDENCE = 55;
  const TESS_EARLY_EXIT_CONF = 85;
  /** @type {Map<string, (dataUrl: string) => void>} */
  const pendingImages = new Map();
  const earlyImages = new Map();
  const TESS_BOOT_MS = 45000;
  const PPOCR_BOOT_MS = 90000;
  const RECOGNIZE_MS = 90000;
  const IMAGE_WAIT_MS = 10000;

  const statusEl = document.getElementById("ocr-host-status");

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
    console.info("[PVHMC OCR]", text);
  }

  function extensionUrl(path) {
    return chrome.runtime.getURL(path);
  }

  function withTimeout(promise, ms, message) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(message));
      }, ms);
      promise.then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  async function readEnginePref() {
    try {
      const data = await chrome.storage.local.get("settings");
      const pref = data?.settings?.ocrEngine;
      if (
        pref === "ppocr" ||
        pref === "tesseract" ||
        pref === "trocr" ||
        pref === "auto"
      ) {
        return pref;
      }
    } catch {
      /* ignore */
    }
    return "auto";
  }

  async function killTessWorker() {
    const pending = tessWorkerPromise;
    tessWorkerPromise = null;
    if (!pending) return;
    try {
      const worker = await pending;
      await worker.terminate();
    } catch {
      /* ignore */
    }
  }

  async function killPpService() {
    const pending = ppServicePromise;
    ppServicePromise = null;
    if (!pending) return;
    try {
      const service = await pending;
      await service.destroy?.();
    } catch {
      /* ignore */
    }
  }

  async function killTrocr() {
    const pending = trocrPromise;
    trocrPromise = null;
    if (!pending) return;
    try {
      const pipe = await pending;
      await pipe?.dispose?.();
    } catch {
      /* ignore */
    }
  }

  function cancelJob() {
    jobEpoch += 1;
    activeJobId = null;
    activePort = null;
    pendingImages.clear();
    earlyImages.clear();
  }

  function abortHard() {
    cancelJob();
    void killTessWorker();
    void killPpService();
    void killTrocr();
    resolvedEngine = null;
    setStatus("OCR canceled — waiting for next snip.");
  }

  function meanWordConfidence(result) {
    const words = (result?.words || []).filter((w) => (w.text || "").trim());
    if (!words.length) return Number(result?.confidence) || 0;
    return (
      words.reduce((a, w) => a + (Number(w.confidence) || 0), 0) / words.length
    );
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

  const INTAKE_LABEL_HINTS = [
    /\bdat(?:\s*e)?\s*:/i,
    /\bnam(?:\s*e)?\s*:/i,
    /\b(?:name\s+of\s+)?org(?:\s*ani[sz]ation)?\s*:/i,
    /\b(?:office\s+)?ph(?:\s*one)?\s*:/i,
    /\bcel(?:\s*l)?\s*:/i,
    /\bem\s*ail\s*:|\be-?mail\s*:/i,
    /\b(?:office\s+)?man(?:\s*ager)?\s*:/i,
    /\b(?:pvhmc\s+)?spons(?:\s*or)?\s*:/i,
    /\b(?:special(?:ty|ity)|sp\s*lty|splty)\s*:/i
  ];

  function countIntakeLabels(text) {
    const s = String(text || "");
    let n = 0;
    for (const re of INTAKE_LABEL_HINTS) {
      if (re.test(s)) n++;
    }
    return n;
  }

  /** Prefer complete forms with intact words over high-conf fragmented OCR. */
  function scoreResult(result) {
    const text = (result?.text || "").trim();
    if (!text) return -1;
    const lines = text.split(/\n/).filter((l) => l.trim()).length;
    const conf = meanWordConfidence(result);
    const spaced = countSpacedLetterArtifacts(text);
    const chars = text.replace(/\s+/g, "").length;
    const labels = countIntakeLabels(text);
    return (
      conf + lines * 6 + labels * 10 + Math.min(40, chars / 8) - spaced * 18
    );
  }

  function engineLabel(engine) {
    if (engine === "ppocr") return "PP-OCR";
    if (engine === "trocr") return "TrOCR";
    return "Tesseract";
  }

  async function probeTessAssets() {
    const paths = [
      "ocr/vendor/worker.min.js",
      "ocr/vendor/tesseract-core-lstm.wasm.js",
      "ocr/vendor/tesseract-core-lstm.wasm",
      "ocr/vendor/lang/eng.traineddata"
    ];
    for (const path of paths) {
      const res = await fetch(extensionUrl(path));
      if (!res.ok) {
        throw new Error(
          `OCR asset missing (${path}: ${res.status}). Reload the extension.`
        );
      }
    }
  }

  async function probePpAssets() {
    const paths = [
      "ocr/ppocr/ppocr-bundle.js",
      "ocr/ppocr/ort-wasm-simd-threaded.mjs",
      "ocr/ppocr/ort-wasm-simd-threaded.wasm",
      "ocr/ppocr/models/det.ort",
      "ocr/ppocr/models/rec.ort",
      "ocr/ppocr/models/dict.txt"
    ];
    for (const path of paths) {
      const res = await fetch(extensionUrl(path), { method: "HEAD" });
      if (!res.ok) {
        // Some hosts reject HEAD — fall back to GET range-less.
        const get = await fetch(extensionUrl(path));
        if (!get.ok) {
          throw new Error(
            `PP-OCR asset missing (${path}: ${get.status}). Run npm run vendor:ppocr.`
          );
        }
      }
    }
  }

  function bootTessWorker() {
    return (async () => {
      if (!globalThis.Tesseract) {
        throw new Error("Tesseract failed to load in the OCR host page.");
      }
      setStatus("Checking Tesseract assets…");
      await probeTessAssets();
      setStatus("Loading English language model (Tesseract)…");
      // workerBlobURL must be false in Chrome extensions: a blob worker cannot
      // importScripts(chrome-extension://…/worker.min.js) and fails with
      // NetworkError. Load the worker script directly from the extension URL.
      const worker = await globalThis.Tesseract.createWorker("eng", 1, {
        workerPath: extensionUrl("ocr/vendor/worker.min.js"),
        corePath: extensionUrl("ocr/vendor/tesseract-core-lstm.wasm.js"),
        langPath: extensionUrl("ocr/vendor/lang/"),
        workerBlobURL: false,
        cacheMethod: "none",
        gzip: false,
        logger: (m) => {
          if (!m?.status) return;
          if (m.status === "loading language traineddata") {
            setStatus("Loading English language model (Tesseract)…");
          } else if (
            m.status === "initializing api" ||
            m.status === "initialized api"
          ) {
            setStatus("Initializing Tesseract…");
          } else if (m.status === "recognizing text" && m.progress != null) {
            setStatus(`Recognizing (Tesseract)… ${Math.round(m.progress * 100)}%`);
          }
        },
        errorHandler: (err) => {
          console.error("[PVHMC OCR] tesseract worker error", err);
        }
      });
      await worker.setParameters({
        tessedit_pageseg_mode: "6",
        preserve_interword_spaces: "1",
        user_defined_dpi: "300",
        thresholding_method: "1"
      });
      return worker;
    })();
  }

  function bootPpService() {
    return (async () => {
      setStatus("Checking PP-OCR assets…");
      await probePpAssets();
      setStatus("Loading PP-OCR models (on-device)…");
      const mod = await import(extensionUrl("ocr/ppocr/ppocr-bundle.js"));
      const service = await mod.createService(
        extensionUrl("ocr/ppocr/models/")
      );
      // Stash mapper on the service for recognize path.
      service.__mapResult = mod.mapResult;
      return service;
    })();
  }

  async function getTessWorker() {
    if (!tessWorkerPromise) {
      tessWorkerPromise = bootTessWorker().catch((err) => {
        tessWorkerPromise = null;
        throw err;
      });
    }
    try {
      return await withTimeout(
        tessWorkerPromise,
        TESS_BOOT_MS,
        "Tesseract language model failed to load. Reload the extension and try again."
      );
    } catch (err) {
      if (/failed to load|asset missing/i.test(err?.message || "")) {
        void killTessWorker();
      }
      throw err;
    }
  }

  async function getPpService() {
    if (!ppServicePromise) {
      ppServicePromise = bootPpService().catch((err) => {
        ppServicePromise = null;
        throw err;
      });
    }
    try {
      return await withTimeout(
        ppServicePromise,
        PPOCR_BOOT_MS,
        "PP-OCR models failed to load. Try Settings → OCR engine → Tesseract, or reload the extension."
      );
    } catch (err) {
      void killPpService();
      throw err;
    }
  }

  async function dataUrlToArrayBuffer(dataUrl) {
    const res = await fetch(dataUrl);
    if (!res.ok) throw new Error("Could not decode OCR image.");
    return res.arrayBuffer();
  }

  function mapTessResult(result, psm = null) {
    const words = (result?.data?.words || []).map((w) => ({
      text: w.text || "",
      confidence: Number(w.confidence) || 0,
      bbox: w.bbox || null
    }));
    return {
      text: (result?.data?.text || "").trim(),
      confidence: Number(result?.data?.confidence) || 0,
      words,
      engine: "tesseract",
      psm
    };
  }

  async function tessRecognizeOnce(worker, dataUrl, psm) {
    await worker.setParameters({
      tessedit_pageseg_mode: String(psm),
      preserve_interword_spaces: "1",
      user_defined_dpi: "300",
      thresholding_method: "1"
    });
    const result = await withTimeout(
      worker.recognize(dataUrl),
      RECOGNIZE_MS,
      "OCR timed out while reading the image. Try a smaller snip."
    );
    return mapTessResult(result, psm);
  }

  /** Multi-PSM pass — keep the highest mean word confidence. */
  async function recognizeWithTessMultiPsm(dataUrl, epoch) {
    const worker = await getTessWorker();
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    setStatus("Recognizing text (Tesseract multi-PSM)…");
    let best = null;
    for (const psm of TESS_PSM_CANDIDATES) {
      if (epoch !== jobEpoch) throw new Error("OCR canceled.");
      setStatus(`Recognizing text (Tesseract PSM ${psm})…`);
      try {
        const mapped = await tessRecognizeOnce(worker, dataUrl, psm);
        const score = scoreResult(mapped);
        if (!best || score > scoreResult(best)) best = mapped;
        if (score >= TESS_EARLY_EXIT_CONF) break;
      } catch (err) {
        if (/canceled/i.test(err?.message || "")) throw err;
        console.warn("[PVHMC OCR] Tesseract PSM failed", psm, err);
      }
    }
    if (!best) throw new Error("Tesseract returned no text.");
    return best;
  }

  /** Per-line PSM 7 — useful for handwriting and sparse snips. */
  async function recognizeWithTessLines(lineDataUrls, epoch) {
    const worker = await getTessWorker();
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    if (!lineDataUrls?.length) return null;
    setStatus(`Recognizing ${lineDataUrls.length} lines (Tesseract)…`);
    const texts = [];
    const words = [];
    let confSum = 0;
    let confN = 0;
    let y = 0;
    for (let i = 0; i < lineDataUrls.length; i++) {
      if (epoch !== jobEpoch) throw new Error("OCR canceled.");
      setStatus(`Recognizing line ${i + 1}/${lineDataUrls.length}…`);
      const mapped = await tessRecognizeOnce(worker, lineDataUrls[i], 7);
      const lineText = (mapped.text || "").trim();
      if (!lineText) continue;
      texts.push(lineText);
      const lineWords = (mapped.words || []).map((w) => ({
        ...w,
        bbox: w.bbox
          ? {
              x0: w.bbox.x0,
              y0: (w.bbox.y0 || 0) + y,
              x1: w.bbox.x1,
              y1: (w.bbox.y1 || 0) + y
            }
          : { x0: 0, y0, x1: 0, y1: y + 24 }
      }));
      words.push(...lineWords);
      confSum += meanWordConfidence(mapped);
      confN += 1;
      y += 28;
    }
    if (!texts.length) return null;
    return {
      text: texts.join("\n"),
      confidence: confN ? Math.round(confSum / confN) : 0,
      words,
      engine: "tesseract",
      psm: 7,
      lineMode: true
    };
  }

  async function recognizeWithTess(dataUrl, epoch, lines, opts = {}) {
    const page = await recognizeWithTessMultiPsm(dataUrl, epoch);
    // Printed intake forms: full-page multi-PSM is more reliable than line crops.
    if (opts.printed || opts.preferPage) return page;
    if (!lines?.length || lines.length < 2) return page;
    try {
      const lined = await recognizeWithTessLines(lines, epoch);
      if (lined && scoreResult(lined) > scoreResult(page)) return lined;
    } catch (err) {
      if (/canceled/i.test(err?.message || "")) throw err;
      console.warn("[PVHMC OCR] line-mode Tesseract failed", err);
    }
    return page;
  }

  async function recognizeWithPp(dataUrl, epoch) {
    const service = await getPpService();
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    setStatus("Recognizing text (PP-OCR)…");
    const buffer = await dataUrlToArrayBuffer(dataUrl);
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    const raw = await withTimeout(
      service.recognize(buffer, { flatten: false, noCache: true }),
      RECOGNIZE_MS,
      "PP-OCR timed out while reading the image. Try a smaller snip."
    );
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    const map = service.__mapResult;
    const mapped = map
      ? map(raw)
      : {
          text: (raw?.text || "").trim(),
          confidence: Math.round((Number(raw?.confidence) || 0) * 100),
          words: [],
          engine: "ppocr"
        };
    mapped.engine = "ppocr";
    return mapped;
  }

  function bootTrocrPipeline() {
    return (async () => {
      setStatus("Loading TrOCR handwriting model…");
      const mod = await import(extensionUrl("ocr/trocr/trocr-bundle.js"));
      const pipe = await mod.createPipeline(extensionUrl("ocr/trocr/"));
      return pipe;
    })();
  }

  async function getTrocrPipeline() {
    if (!trocrPromise) {
      trocrPromise = bootTrocrPipeline().catch((err) => {
        trocrPromise = null;
        throw err;
      });
    }
    return withTimeout(
      trocrPromise,
      PPOCR_BOOT_MS,
      "TrOCR failed to load. Try Settings → OCR engine → Tesseract, or run npm run vendor:trocr."
    );
  }

  async function recognizeWithTrocr(lineDataUrls, fullDataUrl, epoch) {
    const pipe = await getTrocrPipeline();
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    const inputs =
      lineDataUrls?.length >= 1 ? lineDataUrls : fullDataUrl ? [fullDataUrl] : [];
    if (!inputs.length) throw new Error("No image for TrOCR.");
    setStatus(`Recognizing handwriting (TrOCR, ${inputs.length} line${inputs.length === 1 ? "" : "s"})…`);
    const texts = [];
    const words = [];
    let y = 0;
    for (let i = 0; i < inputs.length; i++) {
      if (epoch !== jobEpoch) throw new Error("OCR canceled.");
      setStatus(`TrOCR line ${i + 1}/${inputs.length}…`);
      const out = await withTimeout(
        pipe.recognize(inputs[i]),
        RECOGNIZE_MS,
        "TrOCR timed out on a line. Try a tighter crop."
      );
      const lineText = String(out?.text || "").trim();
      if (!lineText) continue;
      texts.push(lineText);
      // TrOCR does not emit word boxes — approximate for highlighting.
      lineText.split(/\s+/).forEach((tok, idx) => {
        words.push({
          text: tok,
          confidence: Number(out?.confidence) || 75,
          bbox: { x0: idx * 40, y0: y, x1: idx * 40 + 36, y1: y + 22 }
        });
      });
      y += 28;
    }
    if (!texts.length) throw new Error("TrOCR returned no text.");
    return {
      text: texts.join("\n"),
      confidence: 75,
      words,
      engine: "trocr",
      lineMode: inputs.length > 1
    };
  }

  /**
   * Warm / resolve the default print engine (not job-specific handwriting).
   * @returns {'ppocr'|'tesseract'|'trocr'}
   */
  async function ensureEngine() {
    if (
      resolvedEngine === "ppocr" ||
      resolvedEngine === "tesseract" ||
      resolvedEngine === "trocr"
    ) {
      return resolvedEngine;
    }
    const pref = await readEnginePref();
    if (pref === "trocr") {
      try {
        await getTrocrPipeline();
        resolvedEngine = "trocr";
        return resolvedEngine;
      } catch (err) {
        console.warn("[PVHMC OCR] TrOCR init failed; using Tesseract", err);
        setStatus("TrOCR unavailable — using Tesseract…");
        await getTessWorker();
        resolvedEngine = "tesseract";
        return resolvedEngine;
      }
    }
    if (pref === "tesseract") {
      await getTessWorker();
      resolvedEngine = "tesseract";
      return resolvedEngine;
    }
    if (pref === "ppocr") {
      await getPpService();
      resolvedEngine = "ppocr";
      return resolvedEngine;
    }
    // auto: try PP-OCR, fall back to Tesseract on init failure
    try {
      await getPpService();
      resolvedEngine = "ppocr";
      return resolvedEngine;
    } catch (err) {
      console.warn("[PVHMC OCR] PP-OCR init failed; falling back to Tesseract", err);
      setStatus("PP-OCR unavailable — using Tesseract…");
      await getTessWorker();
      resolvedEngine = "tesseract";
      return resolvedEngine;
    }
  }

  function ppNeedsFallback(result) {
    const text = (result?.text || "").trim();
    if (!text) return true;
    if (!(result?.words || []).length && text.length < 3) return true;
    if (countSpacedLetterArtifacts(text) >= 2) return true;
    // Sparse line count on a tall-ish form → likely missed detections.
    const lines = text.split(/\n/).filter((l) => l.trim()).length;
    if (lines > 0 && lines <= 3 && text.length > 40) return true;
    return meanWordConfidence(result) < PP_MIN_CONFIDENCE;
  }

  async function recognizeDataUrl(dataUrl, epoch, job = {}) {
    if (!dataUrl) {
      throw new Error("OCR image missing — try the snip again.");
    }
    const lines = Array.isArray(job.lines) ? job.lines.filter(Boolean) : [];
    const handwriting = !!job.handwriting || job.profile === "handwriting";
    const printed = !!job.printed;
    const dualVote = !!job.dualVote || printed;
    const preferEngine = String(job.preferEngine || "").toLowerCase();
    const pref = await readEnginePref();
    const tessOpts = { printed, preferPage: printed || !handwriting };
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");

    // Explicit engine override (intake retry / debugging).
    if (preferEngine === "tesseract") {
      await getTessWorker();
      return recognizeWithTess(dataUrl, epoch, lines, tessOpts);
    }
    if (preferEngine === "ppocr") {
      await getPpService();
      return recognizeWithPp(dataUrl, epoch);
    }

    // Handwriting path: TrOCR on line crops — never for detected print UI.
    if (
      !printed &&
      (pref === "trocr" ||
        (handwriting && (pref === "auto" || pref === "trocr")))
    ) {
      try {
        return await recognizeWithTrocr(lines, dataUrl, epoch);
      } catch (err) {
        if (/canceled/i.test(err?.message || "")) throw err;
        console.warn("[PVHMC OCR] TrOCR failed; falling back to Tesseract", err);
        setStatus("TrOCR failed — retrying with Tesseract…");
        return recognizeWithTess(dataUrl, epoch, lines, tessOpts);
      }
    }

    const engine = await ensureEngine();
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");

    // Printed / document path: always dual-vote PP-OCR vs Tesseract when auto.
    // Picking the higher-scoring result recovers dropped intake labels that
    // either engine alone misses.
    if (
      dualVote &&
      pref === "auto" &&
      (engine === "ppocr" || printed)
    ) {
      let pp = null;
      let tess = null;
      try {
        setStatus("Recognizing (PP-OCR)…");
        pp = await recognizeWithPp(dataUrl, epoch);
      } catch (err) {
        if (/canceled/i.test(err?.message || "")) throw err;
        console.warn("[PVHMC OCR] PP-OCR recognize failed during vote", err);
        void killPpService();
      }
      if (epoch !== jobEpoch) throw new Error("OCR canceled.");
      try {
        setStatus("Recognizing (Tesseract)…");
        tess = await recognizeWithTess(dataUrl, epoch, lines, tessOpts);
      } catch (err) {
        if (/canceled/i.test(err?.message || "")) throw err;
        console.warn("[PVHMC OCR] Tesseract recognize failed during vote", err);
      }
      if (pp && tess) {
        const pick = scoreResult(tess) >= scoreResult(pp) ? tess : pp;
        console.info(
          "[PVHMC OCR] dual-vote",
          "pp=",
          scoreResult(pp).toFixed(1),
          "tess=",
          scoreResult(tess).toFixed(1),
          "labels=",
          countIntakeLabels(pick.text || ""),
          "→",
          pick.engine
        );
        return pick;
      }
      if (pp) return pp;
      if (tess) return tess;
      throw new Error("OCR recognition failed (both engines).");
    }

    if (engine === "ppocr") {
      try {
        const mapped = await recognizeWithPp(dataUrl, epoch);
        if (pref === "auto" && ppNeedsFallback(mapped)) {
          console.warn(
            "[PVHMC OCR] PP-OCR low confidence/empty/fragmented — falling back to Tesseract",
            meanWordConfidence(mapped),
            countSpacedLetterArtifacts(mapped.text || "")
          );
          setStatus("PP-OCR uncertain — retrying with Tesseract…");
          const tess = await recognizeWithTess(dataUrl, epoch, lines, tessOpts);
          return scoreResult(tess) >= scoreResult(mapped) ? tess : mapped;
        }
        return mapped;
      } catch (err) {
        if (pref !== "auto" || /canceled/i.test(err?.message || "")) throw err;
        console.warn("[PVHMC OCR] PP-OCR recognize failed; falling back", err);
        setStatus("PP-OCR failed — retrying with Tesseract…");
        void killPpService();
        resolvedEngine = "tesseract";
        return recognizeWithTess(dataUrl, epoch, lines, tessOpts);
      }
    }
    return recognizeWithTess(dataUrl, epoch, lines, tessOpts);
  }

  function waitForImage(id) {
    if (earlyImages.has(id)) {
      const dataUrl = earlyImages.get(id);
      earlyImages.delete(id);
      return Promise.resolve(dataUrl);
    }
    return withTimeout(
      new Promise((resolve) => {
        pendingImages.set(id, resolve);
      }),
      IMAGE_WAIT_MS,
      "OCR image was not delivered to the worker. Try From clipboard again."
    ).finally(() => {
      pendingImages.delete(id);
      earlyImages.delete(id);
    });
  }

  function acceptImage(id, dataUrl) {
    if (!id || !dataUrl) return;
    const deliver = pendingImages.get(id);
    if (deliver) {
      deliver(dataUrl);
      return;
    }
    earlyImages.set(id, dataUrl);
  }

  function reply(port, payload) {
    try {
      port.postMessage(payload);
    } catch {
      /* ignore */
    }
  }

  function signalReady() {
    try {
      chrome.runtime.sendMessage({ type: "pvh-ocr-host-ready" }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      /* ignore */
    }
  }

  // If the user changes OCR engine in Options, drop warm engines so the next
  // job picks up the new preference.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.settings) return;
      const prevEng = changes.settings.oldValue?.ocrEngine;
      const nextEng = changes.settings.newValue?.ocrEngine;
      const prevProf = changes.settings.oldValue?.ocrProfile;
      const nextProf = changes.settings.newValue?.ocrProfile;
      if (prevEng === nextEng && prevProf === nextProf) return;
      resolvedEngine = null;
      void killPpService();
      void killTessWorker();
      void killTrocr();
      setStatus("OCR settings changed — will reload on next snip.");
      void ensureEngine()
        .then((eng) => {
          setStatus(
            `Ready — on-device OCR idle (${engineLabel(eng)}).`
          );
          signalReady();
        })
        .catch((err) => {
          setStatus(err?.message || "OCR engine failed to start.");
        });
    });
  } catch {
    /* ignore */
  }

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "pvh-ocr") return;

    port.onDisconnect.addListener(() => {
      if (activePort === port) cancelJob();
    });

    port.onMessage.addListener((msg) => {
      if (msg?.type === "ping") {
        reply(port, { type: "pong", id: msg.id });
        return;
      }
      if (msg?.type === "abort") {
        abortHard();
        reply(port, { type: "aborted", id: msg.id });
        return;
      }
      if (msg?.type === "image") {
        acceptImage(msg.id, msg.dataUrl);
        return;
      }
      if (msg?.type !== "recognize") return;

      const id = msg.id;
      void (async () => {
        cancelJob();
        const epoch = jobEpoch;
        activePort = port;
        activeJobId = id;

        const imagePromise = msg.dataUrl
          ? Promise.resolve(msg.dataUrl)
          : waitForImage(id);
        reply(port, { type: "ack", id });

        try {
          const dataUrl = await imagePromise;
          const result = await recognizeDataUrl(dataUrl, epoch, {
            lines: msg.lines,
            profile: msg.profile,
            handwriting: msg.handwriting,
            printed: msg.printed,
            dualVote: msg.dualVote,
            preferEngine: msg.preferEngine
          });
          if (epoch !== jobEpoch || activeJobId !== id) {
            reply(port, {
              type: "result",
              id,
              ok: false,
              error: "OCR canceled."
            });
            return;
          }
          setStatus(
            `Ready — on-device OCR idle (${engineLabel(result.engine)}).`
          );
          reply(port, { type: "result", id, ok: true, result });
        } catch (err) {
          if (
            /timed out|failed to load|asset missing|models failed|TrOCR failed to load/i.test(
              err?.message || ""
            )
          ) {
            void killTessWorker();
            void killPpService();
            void killTrocr();
            resolvedEngine = null;
          }
          setStatus(err?.message || "OCR failed.");
          reply(port, {
            type: "result",
            id,
            ok: false,
            error: err?.message || String(err)
          });
        } finally {
          if (activeJobId === id) {
            activeJobId = null;
            activePort = null;
          }
        }
      })();
    });
  });

  signalReady();
  setStatus("Starting on-device OCR engine…");
  void ensureEngine()
    .then((eng) => {
      setStatus(
        `Ready — on-device OCR idle (${engineLabel(eng)}). Closes with the results window.`
      );
      signalReady();
    })
    .catch((err) => {
      setStatus(err?.message || "OCR engine failed to start.");
      console.warn("[PVHMC OCR] preload failed", err);
    });
})();
