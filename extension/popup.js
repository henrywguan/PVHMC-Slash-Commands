import { getSettings, saveSettings } from "./lib/storage.js";

const enabledEl = document.getElementById("enabled");
const triggerEl = document.getElementById("trigger");
const triggerLabel = document.getElementById("trigger-label");
const ocrStatus = document.getElementById("ocr-status");
const ocrDrop = document.getElementById("ocr-drop");
const ocrFile = document.getElementById("ocr-file");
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

async function openOcrStandalone(payload = {}) {
  let imageKey = null;
  if (payload.imageSource) {
    imageKey = `ocr-img-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      if (!chrome.storage?.session) {
        throw new Error(
          "Clipboard handoff unavailable. Reload the extension, then try again."
        );
      }
      await chrome.storage.session.set({ [imageKey]: payload.imageSource });
    } catch (err) {
      const raw = err?.message || String(err);
      setOcrStatus(
        /quota|too large|bytes/i.test(raw)
          ? "Screenshot is too large. Try a smaller Win+Shift+S snip."
          : raw || "Could not prepare the screenshot for OCR.",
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

  if (payload.startRegion && isRestrictedTabUrl(url)) {
    setOcrStatus(
      "Region capture needs a normal webpage. Use From clipboard or upload — works on New Tab too.",
      true
    );
    return false;
  }

  // New Tab / Settings / store / no tab → standalone OCR window.
  if (!tab?.id || isRestrictedTabUrl(url)) {
    setOcrStatus("Opening OCR window…");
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
    // Fall back to standalone if the tab still can't host content scripts.
    console.warn(err);
    setOcrStatus("Opening OCR window…");
    return openOcrStandalone(payload);
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleImageFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    setOcrStatus("Please choose an image file.", true);
    return;
  }
  setOcrStatus("Opening OCR…");
  try {
    const dataUrl = await readFileAsDataUrl(file);
    await openOcrOnPage({ imageSource: dataUrl });
  } catch (err) {
    setOcrStatus(err?.message || "Upload failed.", true);
  }
}

async function handleClipboardImage() {
  setOcrStatus("Reading clipboard…");
  try {
    const dataUrl = await ClipboardImage.readClipboardImageAsDataUrl();
    setOcrStatus("Opening OCR…");
    await openOcrOnPage({ imageSource: dataUrl });
  } catch (err) {
    setOcrStatus(err?.message || "Clipboard read failed.", true);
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

document.getElementById("ocr-region").addEventListener("click", async () => {
  setOcrStatus("Starting region capture…");
  await openOcrOnPage({ startRegion: true });
});

document.getElementById("ocr-clipboard").addEventListener("click", () => {
  void handleClipboardImage();
});

ocrDrop.addEventListener("click", () => ocrFile.click());
ocrDrop.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    ocrFile.click();
  }
});

ocrFile.addEventListener("change", async () => {
  const file = ocrFile.files?.[0];
  ocrFile.value = "";
  if (file) await handleImageFile(file);
});

["dragenter", "dragover"].forEach((type) => {
  ocrDrop.addEventListener(type, (e) => {
    e.preventDefault();
    ocrDrop.classList.add("is-drag");
  });
});

["dragleave", "drop"].forEach((type) => {
  ocrDrop.addEventListener(type, (e) => {
    e.preventDefault();
    ocrDrop.classList.remove("is-drag");
  });
});

ocrDrop.addEventListener("drop", async (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (file) await handleImageFile(file);
});

/** Win+Shift+S → Ctrl+V into the popup. */
document.addEventListener("paste", (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (!item.type.startsWith("image/")) continue;
    e.preventDefault();
    const file = item.getAsFile();
    if (file) void handleImageFile(file);
    return;
  }
});

document.getElementById("ext-version").textContent =
  chrome.runtime.getManifest().version;

refresh();
