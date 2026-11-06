# Vendored PP-OCR (on-device)

English PP-OCRv5 mobile int8 + onnxruntime-web **wasm-only** build (single-thread).

Ships `ort-wasm-simd-threaded.mjs` + `.wasm` (not the default jsep ORT assets).

Regenerate:

```bash
npm install
npm run vendor:ppocr
```

Models: Hugging Face `snowfluke/ppu-paddle-ocr-models` (det/rec/dict).
Nothing is fetched at runtime — all assets ship inside the extension folder.
