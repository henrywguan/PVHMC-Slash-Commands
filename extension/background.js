/**
 * MV3 service worker — seed sample Remedyforce commands on install.
 * TextZen opens options on icon click; we use a popup instead and keep
 * options available via chrome.runtime.openOptionsPage from the popup.
 */

import { seedIfEmpty, getCommands, getSettings } from "./lib/storage.js";

async function loadSampleCommands() {
  const url = chrome.runtime.getURL("data/sample-commands.json");
  const res = await fetch(url);
  return res.json();
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const samples = await loadSampleCommands();
    await seedIfEmpty(samples);
    console.info("[PVHMC Slash] seeded sample commands");
  } catch (err) {
    console.error("[PVHMC Slash] seed failed", err);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "pvh-get-state") {
    Promise.all([getCommands(), getSettings()]).then(([commands, settings]) => {
      sendResponse({ commands, settings });
    });
    return true;
  }

  if (msg?.type === "pvh-capture-visible-tab") {
    const windowId = sender?.tab?.windowId;
    const opts = { format: "png" };
    const capture = windowId == null
      ? chrome.tabs.captureVisibleTab(opts)
      : chrome.tabs.captureVisibleTab(windowId, opts);
    capture
      .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  return false;
});
