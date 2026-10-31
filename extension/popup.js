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

async function openOcrOnPage(payload) {
  const tab = await activeTab();
  if (!tab?.id) {
    setOcrStatus("No active tab found.", true);
    return false;
  }
  const url = tab.url || "";
  if (
    url.startsWith("chrome://") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("edge://") ||
    url.startsWith("about:")
  ) {
    setOcrStatus("Open a normal webpage first, then try OCR.", true);
    return false;
  }

  try {
    // Target the top frame only — Remedyforce uses many iframes, and a child
    // frame answering first used to surface "OCR opens on the top-level page."
    const res = await chrome.tabs.sendMessage(
      tab.id,
      { type: "pvh-open-ocr", ...payload },
      { frameId: 0 }
    );
    if (!res?.ok) {
      setOcrStatus(res?.error || "Could not open OCR on this page.", true);
      return false;
    }
    window.close();
    return true;
  } catch {
    setOcrStatus(
      "Reload this tab after installing/updating the extension, then try again.",
      true
    );
    return false;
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
