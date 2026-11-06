# Vendored TrOCR (handwriting)

English handwriting recognizer: `Xenova/trocr-small-handwritten` (quantized ONNX).

Regenerate:

```bash
npm install
npm run vendor:trocr
```

Models stay on-device. The OCR host loads `trocr-bundle.js` and the files under
`Xenova/trocr-small-handwritten/`. ORT WASM is reused from `../ppocr/`.
