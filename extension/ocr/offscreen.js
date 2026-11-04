/**
 * Offscreen OCR host — Tesseract worker runs in the extension origin.
 * Talks to the service worker over a named port (avoids nested sendMessage).
 */
(() => {
  let workerPromise = null;

  function extensionUrl(path) {
    return chrome.runtime.getURL(path);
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
        workerBlobURL: false
      });
    })();
    try {
      return await workerPromise;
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
    const result = await worker.recognize(dataUrl);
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

  /** Legacy path: image parked in session storage by a trusted context. */
  async function recognizeFromKey(imageKey) {
    const bag = await chrome.storage.session.get(imageKey);
    const dataUrl = bag[imageKey];
    await chrome.storage.session.remove(imageKey);
    return recognizeDataUrl(dataUrl);
  }

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "pvh-ocr") return;
    port.onMessage.addListener((msg) => {
      if (msg?.type !== "recognize") return;
      const work = msg.dataUrl
        ? recognizeDataUrl(msg.dataUrl)
        : recognizeFromKey(msg.imageKey);
      work
        .then((result) => port.postMessage({ id: msg.id, ok: true, result }))
        .catch((err) =>
          port.postMessage({
            id: msg.id,
            ok: false,
            error: err?.message || String(err)
          })
        );
    });
  });
})();
