/**
 * TrOCR handwritten recognizer for the OCR host page.
 * Bundled to extension/ocr/trocr/trocr-bundle.js by scripts/vendor-trocr.mjs.
 */
import { env, pipeline } from "@huggingface/transformers";

const MODEL_ID = "Xenova/trocr-small-handwritten";

/**
 * @param {string} baseUrl chrome-extension://…/ocr/trocr/
 */
export async function createPipeline(baseUrl) {
  const root = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;

  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  env.useBrowserCache = false;
  env.localModelPath = root;

  // Reuse non-jsep ORT WASM already vendored next to PP-OCR.
  const wasmBase = new URL("../ppocr/", root).href;
  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    env.backends.onnx.wasm.wasmPaths = {
      mjs: new URL("ort-wasm-simd-threaded.mjs", wasmBase).href,
      wasm: new URL("ort-wasm-simd-threaded.wasm", wasmBase).href
    };
  }

  const captioner = await pipeline("image-to-text", MODEL_ID, {
    local_files_only: true,
    dtype: "q8",
    device: "wasm"
  });

  return {
    /**
     * @param {string} dataUrl PNG data URL of a single line (or page crop)
     */
    async recognize(dataUrl) {
      const out = await captioner(dataUrl, {
        max_new_tokens: 64
      });
      const text = String(
        Array.isArray(out) ? out[0]?.generated_text : out?.generated_text || ""
      ).trim();
      return { text, confidence: 75 };
    },
    async dispose() {
      try {
        await captioner?.dispose?.();
      } catch {
        /* ignore */
      }
    }
  };
}

export { MODEL_ID };
