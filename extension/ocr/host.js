/**
 * On-device OCR host (extension page or offscreen).
 * Speaks the pvh-ocr port protocol with the service worker.
 *
 * Engines (Settings → OCR engine):
 *   auto      — PP-OCR primary, Tesseract fallback on init/recognize failure
 *   ppocr     — PP-OCR only (English int8 ONNX + ORT WASM)
 *   tesseract — Tesseract.js LSTM only
 *
 * Runs in a normal chrome-extension:// document so Workers + Wasm work
 * without the offscreen BLOBS/WORKERS footguns.
 */
(() => {
  let tessWorkerPromise = null;
  let ppServicePromise = null;
  let activePort = null;
  let activeJobId = null;
  let jobEpoch = 0;
  /** @type {'auto'|'ppocr'|'tesseract'|null} */
  let resolvedEngine = null;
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
      if (pref === "ppocr" || pref === "tesseract" || pref === "auto") return pref;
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
    resolvedEngine = null;
    setStatus("OCR canceled — waiting for next snip.");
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

  async function recognizeWithTess(dataUrl, epoch) {
    const worker = await getTessWorker();
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    setStatus("Recognizing text (Tesseract)…");
    const result = await withTimeout(
      worker.recognize(dataUrl),
      RECOGNIZE_MS,
      "OCR timed out while reading the image. Try a smaller snip."
    );
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    const words = (result?.data?.words || []).map((w) => ({
      text: w.text || "",
      confidence: Number(w.confidence) || 0,
      bbox: w.bbox || null
    }));
    return {
      text: (result?.data?.text || "").trim(),
      confidence: Number(result?.data?.confidence) || 0,
      words,
      engine: "tesseract"
    };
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
    return map ? map(raw) : {
      text: (raw?.text || "").trim(),
      confidence: Math.round((Number(raw?.confidence) || 0) * 100),
      words: [],
      engine: "ppocr"
    };
  }

  /**
   * Resolve which engine to use for this job (and warm it).
   * @returns {'ppocr'|'tesseract'}
   */
  async function ensureEngine() {
    if (resolvedEngine === "ppocr" || resolvedEngine === "tesseract") {
      return resolvedEngine;
    }
    const pref = await readEnginePref();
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
    // auto: try PP-OCR, fall back to Tesseract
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

  async function recognizeDataUrl(dataUrl, epoch) {
    if (!dataUrl) {
      throw new Error("OCR image missing — try the snip again.");
    }
    const engine = await ensureEngine();
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");

    if (engine === "ppocr") {
      try {
        return await recognizeWithPp(dataUrl, epoch);
      } catch (err) {
        const pref = await readEnginePref();
        if (pref !== "auto" || /canceled/i.test(err?.message || "")) throw err;
        console.warn("[PVHMC OCR] PP-OCR recognize failed; falling back", err);
        setStatus("PP-OCR failed — retrying with Tesseract…");
        void killPpService();
        resolvedEngine = "tesseract";
        return recognizeWithTess(dataUrl, epoch);
      }
    }
    return recognizeWithTess(dataUrl, epoch);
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
      const prev = changes.settings.oldValue?.ocrEngine;
      const next = changes.settings.newValue?.ocrEngine;
      if (prev === next) return;
      resolvedEngine = null;
      void killPpService();
      void killTessWorker();
      setStatus("OCR engine preference changed — will reload on next snip.");
      void ensureEngine()
        .then((eng) => {
          setStatus(
            `Ready — on-device OCR idle (${eng === "ppocr" ? "PP-OCR" : "Tesseract"}).`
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
          const result = await recognizeDataUrl(dataUrl, epoch);
          if (epoch !== jobEpoch || activeJobId !== id) {
            reply(port, {
              type: "result",
              id,
              ok: false,
              error: "OCR canceled."
            });
            return;
          }
          const label =
            result.engine === "ppocr" ? "PP-OCR" : "Tesseract";
          setStatus(`Ready — on-device OCR idle (${label}).`);
          reply(port, { type: "result", id, ok: true, result });
        } catch (err) {
          if (
            /timed out|failed to load|asset missing|models failed/i.test(
              err?.message || ""
            )
          ) {
            void killTessWorker();
            void killPpService();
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
        `Ready — on-device OCR idle (${eng === "ppocr" ? "PP-OCR" : "Tesseract"}). Closes with the results window.`
      );
      signalReady();
    })
    .catch((err) => {
      setStatus(err?.message || "OCR engine failed to start.");
      console.warn("[PVHMC OCR] preload failed", err);
    });
})();
