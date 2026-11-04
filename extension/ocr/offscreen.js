/**
 * Offscreen OCR host — Tesseract worker runs in the extension origin.
 * Talks to the service worker over a named port (avoids nested sendMessage).
 */
(() => {
  let workerPromise = null;
  const WORKER_BOOT_MS = 45000;
  const RECOGNIZE_MS = 75000;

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

  async function getWorker() {
    if (workerPromise) return workerPromise;
    workerPromise = (async () => {
      if (!globalThis.Tesseract) {
        throw new Error("Tesseract failed to load in the OCR offscreen page.");
      }
      return globalThis.Tesseract.createWorker("eng", 1, {
        workerPath: extensionUrl("ocr/vendor/worker.min.js"),
        corePath: extensionUrl("ocr/vendor/"),
        langPath: extensionUrl("ocr/vendor/lang"),
        // Required in extension pages — blob Workers are blocked.
        workerBlobURL: false
      });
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

  async function recognizeDataUrl(dataUrl) {
    if (!dataUrl) {
      throw new Error("OCR image missing — try the snip again.");
    }
    const worker = await getWorker();
    const result = await withTimeout(
      worker.recognize(dataUrl),
      RECOGNIZE_MS,
      "OCR timed out while reading the image. Try a smaller snip."
    );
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

  /** Image parked in session storage by the trusted service worker. */
  async function recognizeFromKey(imageKey) {
    if (!imageKey) {
      throw new Error("OCR image missing — try the snip again.");
    }
    const bag = await chrome.storage.session.get(imageKey);
    const dataUrl = bag[imageKey];
    if (!dataUrl) {
      throw new Error("OCR image expired — snip again, then use From clipboard.");
    }
    // Leave the key until recognize succeeds so the SW can retry on transient fails.
    const result = await recognizeDataUrl(dataUrl);
    try {
      await chrome.storage.session.remove(imageKey);
    } catch {
      /* ignore */
    }
    return result;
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
    port.onMessage.addListener((msg) => {
      if (msg?.type === "ping") {
        reply(port, { type: "pong", id: msg.id });
        return;
      }
      if (msg?.type !== "recognize") return;
      const id = msg.id;
      // Ack immediately so the SW knows we accepted the job (avoids stuck 0%).
      reply(port, { type: "ack", id });

      const work = msg.imageKey
        ? recognizeFromKey(msg.imageKey)
        : recognizeDataUrl(msg.dataUrl);

      work
        .then((result) => reply(port, { type: "result", id, ok: true, result }))
        .catch((err) =>
          reply(port, {
            type: "result",
            id,
            ok: false,
            error: err?.message || String(err)
          })
        );
    });
  });

  // Tell the service worker this document is ready to accept OCR ports.
  try {
    chrome.runtime.sendMessage({ type: "pvh-ocr-offscreen-ready" }, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    /* SW may be restarting — ping path covers this */
  }
})();
