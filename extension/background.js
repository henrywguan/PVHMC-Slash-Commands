/**
 * MV3 service worker — seed samples, inject OCR (CSP-safe), tab capture.
 */

import { seedIfEmpty } from "./lib/storage.js";

/** Injected into the content-script isolated world (top frame). */
const OCR_FILES = [
  "lib/ocr-template.js",
  "lib/clipboard-image.js",
  "ocr/vendor/tesseract.min.js",
  "lib/ocr-engine.js",
  "content/ocr-panel.js"
];

let intakeTemplatePromise = null;

async function loadSampleCommands() {
  const url = chrome.runtime.getURL("data/sample-commands.json");
  const res = await fetch(url);
  return res.json();
}

async function loadIntakeTemplate() {
  if (!intakeTemplatePromise) {
    intakeTemplatePromise = fetch(
      chrome.runtime.getURL("data/templates/intake.json")
    ).then(async (res) => {
      if (!res.ok) throw new Error("Failed to load OCR intake template");
      return res.json();
    });
  }
  try {
    return await intakeTemplatePromise;
  } catch (err) {
    intakeTemplatePromise = null;
    throw err;
  }
}

async function ensureOcrInjected(tabId) {
  if (tabId == null) throw new Error("No tab for OCR injection");

  const [{ result: already }] = await chrome.scripting.executeScript({
    target: { tabId, allFrames: false },
    world: "ISOLATED",
    func: () =>
      !!(
        globalThis.PvhOcrPanel &&
        globalThis.PvhOcrEngine &&
        globalThis.PvhOcrTemplate &&
        globalThis.Tesseract
      )
  });
  if (already) return;

  await chrome.scripting.executeScript({
    target: { tabId, allFrames: false },
    world: "ISOLATED",
    files: OCR_FILES
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    // Drop keys left by the removed GitHub update-check feature.
    await chrome.storage.local.remove(["updateCheck", "githubUpdateToken"]);
    const samples = await loadSampleCommands();
    await seedIfEmpty(samples);
    console.info("[PVHMC Slash] seeded sample commands");
  } catch (err) {
    console.error("[PVHMC Slash] seed failed", err);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "pvh-ensure-ocr") {
    ensureOcrInjected(sender?.tab?.id)
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  if (msg?.type === "pvh-ocr-template") {
    loadIntakeTemplate()
      .then((template) => sendResponse({ ok: true, template }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  if (msg?.type !== "pvh-capture-visible-tab") return false;

  const windowId = sender?.tab?.windowId;
  const opts = { format: "png" };
  const capture =
    windowId == null
      ? chrome.tabs.captureVisibleTab(opts)
      : chrome.tabs.captureVisibleTab(windowId, opts);

  capture
    .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
    .catch((err) =>
      sendResponse({ ok: false, error: err?.message || String(err) })
    );
  return true;
});
