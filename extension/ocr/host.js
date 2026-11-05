/**
 * On-device OCR host (extension page or offscreen).
 * Speaks the pvh-ocr port protocol with the service worker.
 *
 * Runs in a normal chrome-extension:// document so Workers + Wasm work
 * without the offscreen BLOBS/WORKERS footguns.
 */
(() => {
  let workerPromise = null;
  let activePort = null;
  let activeJobId = null;
  let jobEpoch = 0;
  /** @type {Map<string, (dataUrl: string) => void>} */
  const pendingImages = new Map();
  const earlyImages = new Map();
  const WORKER_BOOT_MS = 45000;
  const RECOGNIZE_MS = 60000;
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

  async function killWorker() {
    const pending = workerPromise;
    workerPromise = null;
    if (!pending) return;
    try {
      const worker = await pending;
      await worker.terminate();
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
    void killWorker();
    setStatus("OCR canceled — waiting for next snip.");
  }

  async function probeAssets() {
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

  function bootWorker() {
    return (async () => {
      if (!globalThis.Tesseract) {
        throw new Error("Tesseract failed to load in the OCR host page.");
      }
      setStatus("Checking OCR assets…");
      await probeAssets();
      setStatus("Loading English language model (on-device)…");
      // English documents only — LSTM OEM, no Legacy / no other langs.
      const worker = await globalThis.Tesseract.createWorker("eng", 1, {
        workerPath: extensionUrl("ocr/vendor/worker.min.js"),
        corePath: extensionUrl("ocr/vendor/tesseract-core-lstm.wasm.js"),
        langPath: extensionUrl("ocr/vendor/lang/"),
        workerBlobURL: true,
        cacheMethod: "none",
        gzip: false,
        logger: (m) => {
          if (!m?.status) return;
          if (m.status === "loading language traineddata") {
            setStatus("Loading English language model (on-device)…");
          } else if (m.status === "initializing api" || m.status === "initialized api") {
            setStatus("Initializing OCR engine…");
          } else if (m.status === "recognizing text" && m.progress != null) {
            setStatus(`Recognizing… ${Math.round(m.progress * 100)}%`);
          }
        },
        errorHandler: (err) => {
          console.error("[PVHMC OCR] worker error", err);
        }
      });
      // PSM 6 = single uniform block — best default for form / ticket snips.
      // thresholding_method 1 = tiled Otsu (Tesseract 5) — better than global
      // Otsu on uneven UI screenshots / shadowed scans.
      await worker.setParameters({
        tessedit_pageseg_mode: "6",
        preserve_interword_spaces: "1",
        user_defined_dpi: "300",
        thresholding_method: "1"
      });
      return worker;
    })();
  }

  async function getWorker() {
    if (!workerPromise) {
      workerPromise = bootWorker().catch((err) => {
        workerPromise = null;
        throw err;
      });
    }
    try {
      return await withTimeout(
        workerPromise,
        WORKER_BOOT_MS,
        "OCR language model failed to load. Reload the extension and try again."
      );
    } catch (err) {
      if (/failed to load|asset missing/i.test(err?.message || "")) {
        void killWorker();
      }
      throw err;
    }
  }

  async function recognizeDataUrl(dataUrl, epoch) {
    if (!dataUrl) {
      throw new Error("OCR image missing — try the snip again.");
    }
    const worker = await getWorker();
    if (epoch !== jobEpoch) throw new Error("OCR canceled.");
    setStatus("Recognizing text (on-device)…");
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
          setStatus("Ready — on-device OCR idle.");
          reply(port, { type: "result", id, ok: true, result });
        } catch (err) {
          if (/timed out|failed to load|asset missing/i.test(err?.message || "")) {
            void killWorker();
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
  void getWorker()
    .then(() => {
      setStatus("Ready — on-device OCR idle. You can leave this window open.");
      signalReady();
    })
    .catch((err) => {
      setStatus(err?.message || "OCR engine failed to start.");
      console.warn("[PVHMC OCR] preload failed", err);
    });
})();
