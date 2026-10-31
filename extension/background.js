/**
 * MV3 service worker — seed samples, inject OCR (CSP-safe), tab capture,
 * and open OCR from the popup without huge sendMessage payloads.
 */

import { seedIfEmpty } from "./lib/storage.js";

const CONTENT_JS = [
  "lib/form-fields.js",
  "lib/expand.js",
  "content/form-modal.js",
  "content/content.js"
];

const CONTENT_CSS = [
  "content/content.css",
  "content/form-modal.css",
  "content/ocr-panel.css"
];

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

async function ensureContentScripts(tabId) {
  if (tabId == null) throw new Error("No tab for content scripts");

  // Top frame only — enough for popup OCR; avoids iframe about:blank failures.
  const [{ result: already }] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    world: "ISOLATED",
    func: () => !!globalThis.__pvhSlashCommandsLoaded
  });
  if (already) return;

  await chrome.scripting.insertCSS({
    target: { tabId, frameIds: [0] },
    files: CONTENT_CSS
  });
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    world: "ISOLATED",
    files: CONTENT_JS
  });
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

/**
 * Store large clipboard/upload images in session storage, reinject content
 * scripts if the tab was open across an extension reload, then open OCR.
 */
async function openOcrInTab(tabId, payload = {}) {
  if (tabId == null) throw new Error("No active tab found.");

  let imageKey = null;
  if (payload.imageSource) {
    imageKey = `ocr-img-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      await chrome.storage.session.set({ [imageKey]: payload.imageSource });
    } catch {
      throw new Error(
        "Screenshot is too large to pass into OCR. Try a smaller Win+Shift+S snip, or use Capture region on page."
      );
    }
  }

  const message = {
    type: "pvh-open-ocr",
    startRegion: !!payload.startRegion,
    fromClipboard: !!payload.fromClipboard,
    imageKey
  };

  async function send() {
    return chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
  }

  try {
    await ensureContentScripts(tabId);
    await ensureOcrInjected(tabId);
    const res = await send();
    if (!res?.ok) {
      if (imageKey) await chrome.storage.session.remove(imageKey).catch(() => {});
      throw new Error(res?.error || "Could not open OCR on this page.");
    }
    return res;
  } catch (err) {
    if (imageKey) await chrome.storage.session.remove(imageKey).catch(() => {});
    const raw = err?.message || String(err);
    if (/receiving end does not exist|could not establish connection/i.test(raw)) {
      throw new Error(
        "This tab is not ready for the extension yet. Refresh the page, then try again."
      );
    }
    throw err instanceof Error ? err : new Error(raw);
  }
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

  if (msg?.type === "pvh-open-ocr-in-tab") {
    openOcrInTab(msg.tabId, {
      startRegion: msg.startRegion,
      fromClipboard: msg.fromClipboard,
      imageSource: msg.imageSource
    })
      .then(() => sendResponse({ ok: true }))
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
