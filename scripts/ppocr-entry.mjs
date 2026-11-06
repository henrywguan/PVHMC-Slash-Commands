/**
 * Browser entry for on-device PP-OCR (English int8).
 * Bundled into extension/ocr/ppocr/ppocr-bundle.js by scripts/vendor-ppocr.mjs.
 */
// Bundler aliases "onnxruntime-web" → "onnxruntime-web/wasm" so we ship the
// non-jsep WASM files (*.mjs / *.wasm), not missing *.jsep.* assets.
import * as ort from "onnxruntime-web";
import { PaddleOcrService } from "ppu-paddle-ocr/web";

/** Keep WASM single-threaded — Chrome extensions lack COOP/COEP. */
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = {
  mjs: new URL("./ort-wasm-simd-threaded.mjs", import.meta.url).href,
  wasm: new URL("./ort-wasm-simd-threaded.wasm", import.meta.url).href
};

/**
 * @param {string} modelBaseUrl chrome-extension://…/ocr/ppocr/models/
 */
export async function createService(modelBaseUrl) {
  const base = modelBaseUrl.endsWith("/") ? modelBaseUrl : `${modelBaseUrl}/`;
  const service = new PaddleOcrService({
    model: {
      detection: `${base}det.ort`,
      recognition: `${base}rec.ort`,
      charactersDictionary: `${base}dict.txt`
    },
    processing: { engine: "canvas-native" },
    session: {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all"
    },
    recognition: {
      strategy: "per-line",
      mainThreadYieldMs: 10,
      minimumConfidence: 0.35
    },
    debugging: { verbose: false }
  });
  await service.initialize();
  return service;
}

/**
 * Map PP-OCR result → same shape as Tesseract host output
 * (confidence 0–100, words with bbox).
 * @param {import('ppu-paddle-ocr/web').PaddleOcrResult} result
 */
export function mapResult(result) {
  const lines = Array.isArray(result?.lines) ? result.lines : [];
  const flat = lines.flat();
  const words = flat.map((item) => {
    const box = item?.box;
    const conf01 = Number(item?.confidence) || 0;
    return {
      text: item?.text || "",
      confidence: Math.round(conf01 * 100),
      bbox: box
        ? {
            x0: box.x,
            y0: box.y,
            x1: box.x + box.width,
            y1: box.y + box.height
          }
        : null
    };
  });
  const conf01 = Number(result?.confidence) || 0;
  return {
    text: (result?.text || "").trim(),
    confidence: Math.round(conf01 * 100),
    words,
    engine: "ppocr"
  };
}

export { ort };
