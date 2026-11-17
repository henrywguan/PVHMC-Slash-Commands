import { getSettings, saveSettings } from "./lib/storage.js";

const enabledEl = document.getElementById("enabled");
const triggerEl = document.getElementById("trigger");
const triggerLabel = document.getElementById("trigger-label");
const ocrStatus = document.getElementById("ocr-status");
const ocrStart = document.getElementById("ocr-start");
const ClipboardImage = globalThis.PvhClipboardImage;

function setOcrStatus(msg, isError = false) {
  if (!msg) {
    ocrStatus.hidden = true;
    ocrStatus.textContent = "";
    return;
  }
  ocrStatus.hidden = false;
  ocrStatus.textContent = msg;
  ocrStatus.classList.toggle("is-error", isError);
}

async function refresh() {
  const settings = await getSettings();
  enabledEl.checked = settings.enabled !== false;
  triggerEl.value = settings.trigger || "/";
  triggerLabel.textContent = settings.trigger || "/";
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

/** Pages where content scripts / region capture cannot run. */
function isRestrictedTabUrl(url = "") {
  return (
    !url ||
    /^(chrome|chrome-extension|edge|about|devtools|view-source):/i.test(url) ||
    url.startsWith("https://chrome.google.com/webstore") ||
    url.startsWith("https://chromewebstore.google.com")
  );
}

/** Force OCR engine + preprocess to Auto for this one-click path. */
async function ensureAutoOcrSettings() {
  await saveSettings({ ocrEngine: "auto", ocrProfile: "auto" });
}

/**
 * Peek clipboard for an image without treating "empty" as a hard error.
 * @returns {Promise<string|null>} data URL or null
 */
async function tryClipboardImage() {
  if (!ClipboardImage?.readClipboardImageAsDataUrl) return null;
  try {
    return await ClipboardImage.readClipboardImageAsDataUrl();
  } catch (err) {
    const msg = err?.message || String(err || "");
    // No image / permission / unavailable → fall through to the OCR panel.
    if (
      /no image|clipboard permission|not available|could not read|denied/i.test(
        msg
      )
    ) {
      return null;
    }
    throw err;
  }
}

async function openOcrStandalone(payload = {}) {
  let imageKey = null;
  if (payload.imageSource) {
    imageKey = `ocr-img-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      await chrome.storage.session.set({ [imageKey]: payload.imageSource });
    } catch {
      setOcrStatus(
        "Screenshot is too large. Try a smaller Win+Shift+S snip.",
        true
      );
      return false;
    }
  }

  const qs = new URLSearchParams();
  if (imageKey) qs.set("key", imageKey);
  const path = chrome.runtime.getURL("ocr/results.html");
  const url = qs.toString() ? `${path}?${qs}` : path;

  await chrome.windows.create({
    url,
    type: "popup",
    width: 720,
    height: 880,
    focused: true
  });
  window.close();
  return true;
}

async function openOcrOnPage(payload) {
  const tab = await activeTab();
  const url = tab?.url || "";

  // New Tab / Settings / store / no tab → standalone OCR window.
  if (!tab?.id || isRestrictedTabUrl(url)) {
    setOcrStatus("Opening OCR…");
    return openOcrStandalone(payload);
  }

  try {
    const res = await chrome.runtime.sendMessage({
      type: "pvh-open-ocr-in-tab",
      tabId: tab.id,
      ...payload
    });
    if (!res?.ok) {
      setOcrStatus(res?.error || "Could not open OCR on this page.", true);
      return false;
    }
    window.close();
    return true;
  } catch (err) {
    console.warn(err);
    setOcrStatus("Opening OCR…");
    return openOcrStandalone(payload);
  }
}

/**
 * One-click OCR: auto/auto settings → clipboard image if present,
 * otherwise open the OCR modal for region / upload / clipboard.
 */
async function handleOcrClick() {
  ocrStart.disabled = true;
  setOcrStatus("Starting OCR…");
  try {
    await ensureAutoOcrSettings();
    setOcrStatus("Checking clipboard…");
    const dataUrl = await tryClipboardImage();
    if (dataUrl) {
      setOcrStatus("Opening OCR…");
      await openOcrOnPage({ imageSource: dataUrl });
      return;
    }
    setOcrStatus("Opening OCR panel…");
    await openOcrOnPage({});
  } catch (err) {
    setOcrStatus(err?.message || "Could not start OCR.", true);
  } finally {
    ocrStart.disabled = false;
  }
}

enabledEl.addEventListener("change", async () => {
  await saveSettings({ enabled: enabledEl.checked });
});

triggerEl.addEventListener("change", async () => {
  const trigger = (triggerEl.value || "/").slice(0, 3);
  triggerEl.value = trigger;
  triggerLabel.textContent = trigger;
  await saveSettings({ trigger });
});

document.getElementById("open-options").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

ocrStart.addEventListener("click", () => {
  void handleOcrClick();
});

document.getElementById("ext-version").textContent =
  chrome.runtime.getManifest().version;

refresh();
