/**
 * MV3 service worker — seed samples, OCR tab capture, GitHub update check.
 */

import { seedIfEmpty } from "./lib/storage.js";
import { checkForUpdate } from "./lib/update-check.js";

const UPDATE_ALARM = "pvh-update-check";

async function loadSampleCommands() {
  const url = chrome.runtime.getURL("data/sample-commands.json");
  const res = await fetch(url);
  return res.json();
}

async function runUpdateCheckQuiet() {
  try {
    await checkForUpdate();
  } catch (err) {
    console.warn("[PVHMC Slash] update check failed", err);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const samples = await loadSampleCommands();
    await seedIfEmpty(samples);
    console.info("[PVHMC Slash] seeded sample commands");
  } catch (err) {
    console.error("[PVHMC Slash] seed failed", err);
  }
  await runUpdateCheckQuiet();
  chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: 60 * 12 });
});

chrome.runtime.onStartup.addListener(() => {
  void runUpdateCheckQuiet();
  chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: 60 * 12 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === UPDATE_ALARM) void runUpdateCheckQuiet();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "pvh-check-update") {
    checkForUpdate()
      .then((result) => sendResponse({ ok: true, result }))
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
