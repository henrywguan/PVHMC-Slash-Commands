/**
 * Offscreen OCR host — Tesseract worker runs in the extension origin.
 * Talks to the service worker over a named port (avoids nested sendMessage).
 *
 * Prefer an inline dataUrl on the recognize message. A follow-up "image"
 * message is supported as a fallback (waiter is registered BEFORE ack so
 * the SW push cannot race past us).
 *
 * The Tesseract worker is reused across jobs. Killing it on every recognize
 * forced a full language-model reload and made OCR look stuck on
 * "Loading OCR language model…". Only terminate on abort/timeout.
 */
(() => {
  let workerPromise = null;
  let activePort = null;
  let activeJobId = null;
  let jobEpoch = 0;
  /** @type {Map<string, (dataUrl: string) => void>} */
  const pendingImages = new Map();
  /** Early image pushes that arrived before the waiter was registered. */
  const earlyImages = new Map();
  const WORKER_BOOT_MS = 60000;
  const RECOGNIZE_MS = 60000;
  const IMAGE_WAIT_MS = 10000;

  function extensionUrl(path) {
    return chrome.runtime.getURL(path);
  }

  function withTimeout(promise, ms, message) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(message)), ms);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  async function killWorker() {
    const pending = workerPromise;
    workerPromise = null;
    if (!pending) return;
    try {
      const worker = await pending;
      await worker.terminate();
    } catch {
      /* already dead or never finished booting */
    }
  }

  /** Cancel the in-flight job without tearing down a healthy worker. */
  function cancelJob() {
    jobEpoch += 1;
    activeJobId = null;
    activePort = null;
    pendingImages.clear();
    earlyImages.clear();
  }

  /** Cancel job AND terminate worker (timeout / explicit abort only). */
  function abortHard() {
    cancelJob();
    void killWorker();
  }

  async function getWorker() {
    if (workerPromise) return workerPromise;
    workerPromise = (async () => {
      if (!globalThis.Tesseract) {
        throw new Error("Tesseract failed to load in the OCR offscreen page.");
      }
      // OEM 1 = LSTM only. Point corePath at the non-SIMD build — SIMD
      // feature detection inside extension Workers is flaky and can hang.
      // cacheMethod "none" avoids IndexedDB in offscreen docs (also hangs).
      const worker = await globalThis.Tesseract.createWorker("eng", 1, {
        workerPath: extensionUrl("ocr/vendor/worker.min.js"),
        corePath: extensionUrl("ocr/vendor/tesseract-core-lstm.wasm.js"),
        langPath: extensionUrl("ocr/vendor/lang/"),
        workerBlobURL: false,
        cacheMethod: "none",
        gzip: true,
        logger: (m) => {
          if (m?.status) {
            console.info("[PVHMC OCR]", m.status, m.progress ?? "");
          }
        },
        errorHandler: (err) => {
          console.error("[PVHMC OCR] worker error", err);
        }
      });
      return worker;
    })();
    try {
      return await withTimeout(
        workerPromise,
        WORKER_BOOT_MS,
        "OCR language model failed to load. Reload the extension and try again."
      );
    } catch (err) {
      workerPromise = null;
      throw err;
    }
  }

  async function recognizeDataUrl(dataUrl, epoch) {
    if (!dataUrl) {
      throw new Error("OCR image missing — try the snip again.");
    }
    const worker = await getWorker();
    if (epoch !== jobEpoch) {
      throw new Error("OCR canceled.");
    }
    const result = await withTimeout(
      worker.recognize(dataUrl),
      RECOGNIZE_MS,
      "OCR timed out while reading the image. Try a smaller snip."
    );
    if (epoch !== jobEpoch) {
      throw new Error("OCR canceled.");
    }
    const words = (result?.data?.words || []).map((w) => ({
      text: w.text || "",
      confidence: Number(w.confidence) || 0,
      bbox: w.bbox || null
    }));
    return {
      text: (result?.data?.text || "").trim(),
      confidence: Number(result?.data?.confidence) || 0,
      words
    };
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
      /* port already closed */
    }
  }

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "pvh-ocr") return;

    port.onDisconnect.addListener(() => {
      if (activePort === port) {
        // Soft cancel — keep the warmed language model for the next snip.
        cancelJob();
      }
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
        // Soft-cancel any previous job; keep the worker/language model warm.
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
          if (epoch !== jobEpoch || activeJobId !== id) return;
          reply(port, { type: "result", id, ok: true, result });
        } catch (err) {
          if (epoch !== jobEpoch || activeJobId !== id) return;
          if (/timed out|failed to load/i.test(err?.message || "")) {
            void killWorker();
          }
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

  // Signal ready, then warm the language model in the background so the
  // first From-clipboard click does not sit on "Loading OCR language model…".
  try {
    chrome.runtime.sendMessage({ type: "pvh-ocr-offscreen-ready" }, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    /* SW may be restarting — ping path covers this */
  }
  void getWorker().catch((err) => {
    console.warn("[PVHMC OCR] preload failed", err);
  });
})();
