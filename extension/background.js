/**
 * MV3 service worker — seed sample commands on install; tab capture for /ocr.
 */

import { seedIfEmpty } from "./lib/storage.js";

async function loadSampleCommands() {
  const url = chrome.runtime.getURL("data/sample-commands.json");
  const res = await fetch(url);
  return res.json();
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
