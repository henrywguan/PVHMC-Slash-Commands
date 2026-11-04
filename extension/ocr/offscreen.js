/**
 * Offscreen OCR host — Tesseract worker runs in the extension origin.
 * Talks to the service worker over a named port (avoids nested sendMessage).
 *
 * Prefer an inline dataUrl on the recognize message. A follow-up "image"
 * message is supported as a fallback (waiter is registered BEFORE ack so
 * the SW push cannot race past us).
 *
 * If the SW disconnects or a job times out, we terminate the Tesseract
 * worker so leftover recognize() does not freeze other Chrome tabs.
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
  const WORKER_BOOT_MS = 45000;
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

  function abortActive(reason) {
    jobEpoch += 1;
    activeJobId = null;
    activePort = null;
    pendingImages.clear();
    earlyImages.clear();
    // Do not await killWorker — awaiting a hung createWorker blocks ack
    // past the service worker's accept timeout.
    void killWorker();
    return reason;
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
        abortActive("disconnected");
      }
    });

    port.onMessage.addListener((msg) => {
      if (msg?.type === "ping") {
        reply(port, { type: "pong", id: msg.id });
        return;
      }
      if (msg?.type === "abort") {
        abortActive("abort");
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
        abortActive("replaced");
        const epoch = jobEpoch;
        activePort = port;
        activeJobId = id;

        // Inline dataUrl is preferred. Otherwise wait for a follow-up image
        // push — register the waiter BEFORE ack so the SW cannot win the race.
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
          if (/timed out|failed to load|canceled|not delivered/i.test(err?.message || "")) {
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

  try {
    chrome.runtime.sendMessage({ type: "pvh-ocr-offscreen-ready" }, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    /* SW may be restarting — ping path covers this */
  }
})();
