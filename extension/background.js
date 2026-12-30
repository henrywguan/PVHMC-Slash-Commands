/**
 * MV3 service worker — seed samples, inject OCR UI, on-device Tesseract host,
 * tab capture, and popup → tab OCR open.
 */

import { seedIfEmpty } from "./lib/storage.js";

// Keep in sync with manifest.json content_scripts (classic script order).
const CONTENT_JS = [
  "lib/form-fields.js",
  "lib/expand.js",
  "lib/theme.js",
  "content/form-modal.js",
  "content/content.js"
];

const CONTENT_CSS = [
  "content/content.css",
  "content/form-modal.css",
  "content/ocr-panel.css",
  "themes.css"
];

/**
 * Injected into the page isolated world. Tesseract itself runs in the
 * extension OCR host — never in the host page (Workers are blocked on
 * xd.pvhmc.org / Salesforce).
 */
const OCR_FILES = [
  "lib/ocr-template.js",
  "lib/clipboard-image.js",
  "lib/ocr-engine.js",
  "content/ocr-panel.js"
];

/** Primary host: normal extension page (reliable Workers + Wasm). */
const ENGINE_URL = "ocr/engine.html";
/** Standalone OCR results popup (New Tab / restricted pages). */
const RESULTS_URL = "ocr/results.html";
/** Silent OCR host (preferred). engine.html is fallback only. */
const OFFSCREEN_URL = "ocr/offscreen.html";
const OCR_READY_TIMEOUT_MS = 15000;
const OCR_ACK_TIMEOUT_MS = 8000;
const OCR_JOB_TIMEOUT_MS = 90000;
/** Live ports from open results.html windows. */
let resultsPortCount = 0;
/** In-page OCR modals currently open (per-tab holds). */
let ocrPanelHoldCount = 0;
let closeHostAfterResultsTimer = null;

let intakeTemplatePromise = null;
let hostCreating = null;
/** True after the OCR host has registered its port listener. */
let hostReady = false;
let hostReadyWaiters = [];
/** @type {'engine'|'offscreen'|null} */
let hostMode = null;
let engineWindowId = null;
/**
 * True only while we intentionally opened / need the OCR engine popup.
 * Chrome session restore can reopen engine.html after onStartup; without
 * this flag that restored window would linger on every Chrome launch.
 */
let engineWindowWanted = false;
/**
 * In-memory OCR image park. Content contexts cannot always use
 * chrome.storage.session — never rely on session alone for handoff.
 */
const ocrImageBag = new Map();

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

function markHostReady() {
  hostReady = true;
  const waiters = hostReadyWaiters;
  hostReadyWaiters = [];
  waiters.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
}

function waitHostReady(timeoutMs = OCR_READY_TIMEOUT_MS) {
  if (hostReady) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      hostReadyWaiters = hostReadyWaiters.filter((fn) => fn !== onReady);
      reject(
        new Error(
          "OCR engine failed to start. Reload the extension (chrome://extensions) and try again."
        )
      );
    }, timeoutMs);
    const onReady = () => {
      clearTimeout(timer);
      resolve();
    };
    hostReadyWaiters.push(onReady);
  });
}

async function hasOffscreenDocument() {
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
    });
    return contexts.length > 0;
  }
  if (chrome.offscreen?.hasDocument) {
    return chrome.offscreen.hasDocument();
  }
  return false;
}

function isEngineTabUrl(url) {
  if (!url) return false;
  const base = chrome.runtime.getURL(ENGINE_URL);
  return url === base || url.startsWith(`${base}?`);
}

/**
 * Find OCR engine popup/tabs. Avoid illegal match patterns like `url?*`
 * (Chrome match patterns cannot include query strings — that made dismiss a no-op).
 */
async function findEngineTabs() {
  const found = new Map();
  const base = chrome.runtime.getURL(ENGINE_URL);
  const ocrWild = chrome.runtime.getURL("ocr/*");

  const absorb = (tabs) => {
    for (const t of tabs || []) {
      if (t?.id == null) continue;
      if (t.url && !isEngineTabUrl(t.url)) continue;
      found.set(t.id, t);
    }
  };

  try {
    absorb(await chrome.tabs.query({ url: base }));
  } catch {
    /* ignore */
  }
  try {
    // Wildcard path covers engine.html and any future query variants.
    const tabs = await chrome.tabs.query({ url: ocrWild });
    absorb((tabs || []).filter((t) => isEngineTabUrl(t.url)));
  } catch {
    /* ignore */
  }
  try {
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ["TAB"],
        documentUrls: [base]
      });
      for (const c of contexts || []) {
        if (c.tabId == null) continue;
        try {
          const tab = await chrome.tabs.get(c.tabId);
          if (tab?.id != null) found.set(tab.id, tab);
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }
  try {
    const wins = await chrome.windows.getAll({
      populate: true,
      windowTypes: ["popup", "normal"]
    });
    for (const w of wins || []) {
      absorb((w.tabs || []).filter((t) => isEngineTabUrl(t.url)));
    }
  } catch {
    /* ignore */
  }
  return [...found.values()];
}

async function findEngineTab() {
  const tabs = await findEngineTabs();
  return tabs[0] || null;
}

async function countResultsTabs() {
  const base = chrome.runtime.getURL(RESULTS_URL);
  try {
    // Include both bare results.html and ?key=… query variants.
    const tabs = await chrome.tabs.query({
      url: [base, `${base}?*`]
    });
    return (tabs || []).filter((t) => t.id != null).length;
  } catch {
    return 0;
  }
}

/**
 * When every OCR UI (standalone results + in-page panel) is gone, tear down
 * the OCR engine popup / offscreen host so it does not linger.
 */
function scheduleCloseHostIfNoResults() {
  if (closeHostAfterResultsTimer) clearTimeout(closeHostAfterResultsTimer);
  closeHostAfterResultsTimer = setTimeout(() => {
    closeHostAfterResultsTimer = null;
    void (async () => {
      if (resultsPortCount > 0) return;
      if (ocrPanelHoldCount > 0) return;
      if ((await countResultsTabs()) > 0) return;
      console.info("[PVHMC Slash] OCR UI closed — shutting down OCR host");
      await closeOcrHost();
    })();
  }, 500);
}

/**
 * Always discover engine windows by URL. After a service-worker restart,
 * hostMode / engineWindowId are lost even though the popup is still open —
 * relying on those alone left the engine stranded.
 */
async function closeOcrHost() {
  hostReady = false;
  hostMode = null;
  engineWindowWanted = false;
  const rememberedId = engineWindowId;
  engineWindowId = null;
  const windowIds = new Set();
  if (rememberedId != null) windowIds.add(rememberedId);
  try {
    for (const tab of await findEngineTabs()) {
      if (tab.windowId != null) windowIds.add(tab.windowId);
    }
  } catch {
    /* ignore */
  }
  for (const windowId of windowIds) {
    await chrome.windows.remove(windowId).catch(() => {});
  }
  try {
    if (await hasOffscreenDocument()) {
      await chrome.offscreen.closeDocument();
    }
  } catch {
    /* ignore */
  }
}

function pingOcrHost() {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const port = chrome.runtime.connect({ name: "pvh-ocr" });
    const id = `ping-${Date.now()}`;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
      fn(value);
    };

    timer = setTimeout(() => {
      finish(reject, new Error("OCR host did not respond to ping."));
    }, 2500);

    port.onMessage.addListener((msg) => {
      if (msg?.type === "pong" && msg.id === id) finish(resolve);
    });
    port.onDisconnect.addListener(() => {
      if (settled) return;
      finish(
        reject,
        new Error(chrome.runtime.lastError?.message || "OCR ping failed.")
      );
    });
    try {
      port.postMessage({ type: "ping", id });
    } catch (err) {
      finish(reject, err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/**
 * Legacy visible host — kept for emergency debugging only.
 * Production never calls this: Chrome session-restores engine.html on the
 * next launch, which looked like OCR starting by itself.
 */
async function openEngineWindow() {
  engineWindowWanted = true;
  const existing = await findEngineTab();
  if (existing?.windowId != null) {
    engineWindowId = existing.windowId;
    hostMode = "engine";
    try {
      await chrome.windows.update(existing.windowId, { focused: false });
    } catch {
      /* ignore */
    }
    return;
  }

  // ?wanted=1 is required — bare engine.html self-closes (session restore).
  const win = await chrome.windows.create({
    url: `${chrome.runtime.getURL(ENGINE_URL)}?wanted=1`,
    type: "popup",
    focused: false,
    width: 420,
    height: 260,
    top: 40,
    left: 40
  });
  engineWindowId = win?.id ?? null;
  hostMode = "engine";
}

async function openOffscreenHost() {
  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ["WORKERS", "BLOBS"],
      justification:
        "On-device OCR (Tesseract / PP-OCR / TrOCR) without a visible window."
    });
    hostMode = "offscreen";
  } catch (err) {
    const msg = err?.message || String(err);
    if (/already exists|only a single offscreen/i.test(msg)) {
      hostMode = "offscreen";
      return;
    }
    throw err;
  }
}

/**
 * Silent offscreen host only. Never open engine.html — Chrome would
 * session-restore that popup on the next launch.
 * OCR host starts only when recognize runs (OCR button / panel / slash).
 */
async function ensureOcrHost() {
  if (hostReady) {
    try {
      await pingOcrHost();
      return;
    } catch {
      hostReady = false;
    }
  }

  // Never adopt a session-restored engine popup — close it and use offscreen.
  const stray = await findEngineTabs();
  if (stray.length) {
    console.info(
      "[PVHMC Slash] closing stray OCR engine window(s) before host start"
    );
    await dismissLeftoverEngineWindows();
  }

  // Alive offscreen host but SW lost ready flag.
  if (await hasOffscreenDocument()) {
    hostMode = "offscreen";
    try {
      await pingOcrHost();
      markHostReady();
      return;
    } catch {
      await closeOcrHost();
    }
  }

  if (hostCreating) {
    await hostCreating;
    if (!hostReady) await waitHostReady();
    return;
  }

  hostReady = false;
  hostCreating = (async () => {
    try {
      await openOffscreenHost();
    } catch (err) {
      console.warn("[PVHMC Slash] offscreen OCR host failed", err);
      throw new Error(
        "OCR host could not start. Reload the extension (chrome://extensions) and try again."
      );
    }
  })();
  try {
    await hostCreating;
    await waitHostReady();
  } finally {
    hostCreating = null;
  }
}

function recognizeOverPort({
  imageKey,
  dataUrl,
  lines,
  profile,
  handwriting,
  printed,
  dualVote,
  preferEngine
}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let gotAck = false;
    let ackTimer = null;
    let jobTimer = null;
    const port = chrome.runtime.connect({ name: "pvh-ocr" });
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

    const finish = (fn, value, { killHost = false } = {}) => {
      if (settled) return;
      settled = true;
      if (ackTimer) clearTimeout(ackTimer);
      if (jobTimer) clearTimeout(jobTimer);
      if (killHost) {
        try {
          port.postMessage({ type: "abort", id });
        } catch {
          /* ignore */
        }
      }
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
      if (killHost) {
        // Tear down a wedged host so the next attempt gets a clean boot.
        void closeOcrHost();
      }
      fn(value);
    };

    ackTimer = setTimeout(() => {
      if (settled || gotAck) return;
      finish(
        reject,
        new Error("OCR engine did not accept the job. Reload the extension and try again."),
        { killHost: true }
      );
    }, OCR_ACK_TIMEOUT_MS);
    jobTimer = setTimeout(() => {
      if (settled) return;
      finish(reject, new Error("OCR timed out. Try a smaller snip."), {
        killHost: true
      });
    }, OCR_JOB_TIMEOUT_MS);

    port.onMessage.addListener((msg) => {
      if (msg?.id !== id) return;
      if (msg.type === "ack") {
        gotAck = true;
        clearTimeout(ackTimer);
        // Fallback push if the recognize message had no inline image
        // (should be rare — we send dataUrl with recognize below).
        if (!dataUrl) {
          const payload = ocrImageBag.get(imageKey);
          if (!payload) {
            finish(
              reject,
              new Error("OCR image expired — snip again, then use From clipboard.")
            );
            return;
          }
          try {
            port.postMessage({ type: "image", id, dataUrl: payload });
          } catch (err) {
            finish(reject, err instanceof Error ? err : new Error(String(err)));
          }
        }
        return;
      }
      if (msg.type === "result" || msg.ok === true || msg.ok === false) {
        if (msg.ok) finish(resolve, msg.result, { killHost: false });
        else finish(reject, new Error(msg.error || "OCR failed."));
      }
    });

    port.onDisconnect.addListener(() => {
      if (settled) return;
      const err = chrome.runtime.lastError;
      finish(
        reject,
        new Error(err?.message || "OCR worker disconnected unexpectedly.")
      );
    });

    try {
      // Host is already ready (ensureOcrHost). Send the image with recognize
      // so we cannot lose a follow-up push to a race.
      const payload = dataUrl || ocrImageBag.get(imageKey) || null;
      port.postMessage({
        type: "recognize",
        id,
        imageKey: imageKey || null,
        dataUrl: payload,
        lines: Array.isArray(lines) ? lines : null,
        profile: profile || null,
        handwriting: !!handwriting,
        printed: !!printed,
        dualVote: !!dualVote,
        preferEngine: preferEngine || null
      });
    } catch (err) {
      finish(reject, err instanceof Error ? err : new Error(String(err)));
    }
  });
}

function isTransientOcrStartError(err) {
  const msg = err?.message || String(err || "");
  return /did not accept|disconnected unexpectedly|ping failed|failed to start|not delivered|Receiving end does not exist|Could not establish/i.test(
    msg
  );
}

async function readSessionKey(imageKey) {
  if (!imageKey || !chrome.storage?.session) return null;
  try {
    const bag = await chrome.storage.session.get(imageKey);
    return bag[imageKey] || null;
  } catch {
    return null;
  }
}

async function writeSessionKey(imageKey, dataUrl) {
  if (!imageKey || !dataUrl || !chrome.storage?.session) return false;
  try {
    await chrome.storage.session.set({ [imageKey]: dataUrl });
    return true;
  } catch (err) {
    console.warn("[PVHMC Slash] session write failed", err);
    return false;
  }
}

async function removeSessionKey(imageKey) {
  if (!imageKey || !chrome.storage?.session) return;
  try {
    await chrome.storage.session.remove(imageKey);
  } catch {
    /* ignore */
  }
}

async function parkOcrImage(dataUrl, existingKey) {
  let url = dataUrl || null;
  let imageKey = existingKey || null;

  if (!url && imageKey) {
    url = ocrImageBag.get(imageKey) || (await readSessionKey(imageKey));
  }
  if (!url) {
    throw new Error("OCR image missing — try the snip again.");
  }

  imageKey =
    imageKey ||
    `ocr-img-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  ocrImageBag.set(imageKey, url);
  await writeSessionKey(imageKey, url);
  return { imageKey, dataUrl: url };
}

function forgetOcrImage(imageKey) {
  if (!imageKey) return;
  ocrImageBag.delete(imageKey);
  void removeSessionKey(imageKey);
}

async function runOcrRecognize({
  dataUrl,
  imageKey,
  lines,
  profile,
  handwriting,
  printed,
  dualVote,
  preferEngine
}) {
  if (!dataUrl && !imageKey) {
    throw new Error("OCR image missing — try the snip again.");
  }

  const parked = await parkOcrImage(dataUrl, imageKey);
  let lastErr;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await ensureOcrHost();
      const result = await recognizeOverPort({
        imageKey: parked.imageKey,
        dataUrl: parked.dataUrl,
        lines,
        profile,
        handwriting,
        printed,
        dualVote,
        preferEngine
      });
      forgetOcrImage(parked.imageKey);
      return result;
    } catch (err) {
      lastErr = err;
      ocrImageBag.set(parked.imageKey, parked.dataUrl);
      await writeSessionKey(parked.imageKey, parked.dataUrl);
      if (!isTransientOcrStartError(err) && attempt === 0) {
        await closeOcrHost();
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      if (!isTransientOcrStartError(err)) break;
      await closeOcrHost();
      await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
    }
  }

  forgetOcrImage(parked.imageKey);
  throw lastErr || new Error("OCR worker failed to start.");
}

/**
 * Session storage defaults to extension pages only. Content scripts need
 * TRUSTED_AND_UNTRUSTED_CONTEXTS to read clipboard images parked for OCR.
 */
async function allowSessionStorageInContentScripts() {
  try {
    if (chrome.storage?.session?.setAccessLevel) {
      await chrome.storage.session.setAccessLevel({
        accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS"
      });
    }
  } catch (err) {
    console.warn("[PVHMC Slash] session access level", err);
  }
}

async function ensureContentScripts(tabId) {
  if (tabId == null) throw new Error("No tab for content scripts");

  // Inject into every frame that does not already have the slash stack
  // (Remedyforce / Salesforce often host ticket fields in iframes).
  const checks = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    world: "ISOLATED",
    func: () => !!globalThis.__pvhSlashCommandsLoaded
  });

  const missingFrameIds = (checks || [])
    .filter((row) => !row?.result)
    .map((row) => row.frameId)
    .filter((id) => typeof id === "number");

  if (!missingFrameIds.length) return;

  await chrome.scripting.insertCSS({
    target: { tabId, frameIds: missingFrameIds },
    files: CONTENT_CSS
  });
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: missingFrameIds },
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
        globalThis.PvhOcrTemplate
      )
  });
  if (already) return;

  await chrome.scripting.executeScript({
    target: { tabId, allFrames: false },
    world: "ISOLATED",
    files: OCR_FILES
  });
}

async function openOcrInTab(tabId, payload = {}) {
  if (tabId == null) throw new Error("No active tab found.");

  // Pass the image inline when possible so content scripts do not need
  // storage.session (blocked in page contexts unless access level is opened).
  const message = {
    type: "pvh-open-ocr",
    startRegion: !!payload.startRegion,
    fromClipboard: !!payload.fromClipboard,
    imageSource: payload.imageSource || null
  };

  try {
    await allowSessionStorageInContentScripts();
    await ensureContentScripts(tabId);
    await ensureOcrInjected(tabId);
    // Do not warm the OCR engine here — only start it on recognize so
    // opening the panel / Chrome itself never pops the engine window.
    const res = await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    if (!res?.ok) {
      throw new Error(res?.error || "Could not open OCR on this page.");
    }
    return res;
  } catch (err) {
    const raw = err?.message || String(err);
    if (/receiving end does not exist|could not establish connection/i.test(raw)) {
      throw new Error(
        "This tab is not ready for the extension yet. Refresh the page, then try again."
      );
    }
    if (/message.*length|too long|quota/i.test(raw) && payload.imageSource) {
      // Fallback for oversized clipboard payloads: park in session, open access.
      const imageKey = `ocr-img-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      try {
        ocrImageBag.set(imageKey, payload.imageSource);
        const parked = await writeSessionKey(imageKey, payload.imageSource);
        if (!parked) {
          throw new Error(
            "Clipboard image is too large to hand off to this tab. Open OCR on the page and use From clipboard."
          );
        }
        const res = await chrome.tabs.sendMessage(
          tabId,
          {
            type: "pvh-open-ocr",
            startRegion: false,
            fromClipboard: false,
            imageKey
          },
          { frameId: 0 }
        );
        if (!res?.ok) {
          forgetOcrImage(imageKey);
          throw new Error(res?.error || "Could not open OCR on this page.");
        }
        return res;
      } catch (inner) {
        forgetOcrImage(imageKey);
        throw new Error(
          inner?.message ||
            "Screenshot is too large to pass into OCR. Try a smaller Win+Shift+S snip, or use Capture region on page."
        );
      }
    }
    throw err instanceof Error ? err : new Error(raw);
  }
}

/**
 * Close only visible OCR engine windows. Leaves a live offscreen host alone
 * so opening another Chrome window mid-OCR does not abort recognition.
 */
async function dismissLeftoverEngineWindows() {
  if (engineWindowWanted || hostCreating) return;
  try {
    const windowIds = new Set();
    for (const tab of await findEngineTabs()) {
      if (tab.windowId != null) windowIds.add(tab.windowId);
    }
    for (const windowId of windowIds) {
      await chrome.windows.remove(windowId).catch(() => {});
    }
    if (windowIds.size) {
      engineWindowId = null;
      if (hostMode === "engine") {
        hostReady = false;
        hostMode = null;
      }
      console.info(
        "[PVHMC Slash] closed leftover OCR engine window(s) from prior session"
      );
    }
  } catch (err) {
    console.warn("[PVHMC Slash] leftover OCR engine cleanup failed", err);
  }
}

/**
 * Full leftover cleanup on install/startup: engine popups + idle offscreen.
 * Never create a new host here — OCR starts only when recognize runs.
 */
async function dismissLeftoverOcrHosts() {
  if (engineWindowWanted || hostCreating) return;
  await dismissLeftoverEngineWindows();
  hostReady = false;
  hostMode = null;
  engineWindowId = null;
  try {
    if (await hasOffscreenDocument()) {
      await chrome.offscreen.closeDocument();
    }
  } catch {
    /* ignore */
  }
}

const DISMISS_OCR_ALARM = "pvh-dismiss-ocr-engine";

/**
 * Session restore often lands after onStartup. MV3 service workers can kill
 * setTimeout, so also use chrome.alarms as a durable follow-up.
 */
function scheduleDismissLeftoverOcrHosts() {
  const delays = [0, 400, 1500, 4000, 8000];
  for (const ms of delays) {
    setTimeout(() => {
      void dismissLeftoverOcrHosts();
    }, ms);
  }
  try {
    chrome.alarms.clear(DISMISS_OCR_ALARM);
    // One-shots under 1 minute are rounded up on some Chrome builds — still
    // useful as a late catch for session-restored engine windows.
    chrome.alarms.create(DISMISS_OCR_ALARM, { delayInMinutes: 0.2 });
    chrome.alarms.create(`${DISMISS_OCR_ALARM}-2`, { delayInMinutes: 1 });
  } catch {
    /* alarms permission missing on older installs until reload */
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm?.name?.startsWith(DISMISS_OCR_ALARM)) return;
  void dismissLeftoverEngineWindows();
});

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await allowSessionStorageInContentScripts();
    await chrome.storage.local.remove(["updateCheck", "githubUpdateToken"]);
    const samples = await loadSampleCommands();
    await seedIfEmpty(samples);
    console.info("[PVHMC Slash] seeded sample commands");
    // Never create an OCR host on install/update — only dismiss leftovers.
    scheduleDismissLeftoverOcrHosts();
  } catch (err) {
    console.error("[PVHMC Slash] seed failed", err);
  }
});

chrome.runtime.onStartup?.addListener?.(() => {
  // Chrome may restore the last OCR engine popup after this event fires.
  scheduleDismissLeftoverOcrHosts();
});

// Catch late session-restored engine.html tabs and close them unless OCR
// actively requested the host. Only close the engine window — keep offscreen.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (engineWindowWanted || hostCreating) return;
  const url = changeInfo.url || tab?.url || "";
  if (!isEngineTabUrl(url)) return;
  console.info("[PVHMC Slash] dismissing unsolicited OCR engine tab", tabId);
  void dismissLeftoverEngineWindows();
});

chrome.windows.onCreated.addListener(() => {
  if (engineWindowWanted || hostCreating) return;
  // Session restore may use type "normal" or "popup"; URL may not be ready yet.
  setTimeout(() => {
    if (engineWindowWanted || hostCreating) return;
    void dismissLeftoverEngineWindows();
  }, 300);
});

// Service worker restarts also need the session access level.
void allowSessionStorageInContentScripts();

// results.html keeps a named port open; disconnect ⇒ maybe close the engine.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "pvh-ocr-results") return;
  resultsPortCount += 1;
  if (closeHostAfterResultsTimer) {
    clearTimeout(closeHostAfterResultsTimer);
    closeHostAfterResultsTimer = null;
  }
  port.onDisconnect.addListener(() => {
    resultsPortCount = Math.max(0, resultsPortCount - 1);
    scheduleCloseHostIfNoResults();
  });
});

// Backup: if the results port race-misses, tab removal still tears the host down.
chrome.tabs.onRemoved.addListener(() => {
  scheduleCloseHostIfNoResults();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Restored engine.html closes itself; finish cleanup from the SW too.
  if (msg?.type === "pvh-engine-self-close") {
    void dismissLeftoverEngineWindows();
    sendResponse({ ok: true });
    return false;
  }

  if (msg?.type === "pvh-ocr-host-ready" || msg?.type === "pvh-ocr-offscreen-ready") {
    // Never adopt a session-restored / unsolicited engine.html as the host.
    const tabUrl = sender?.tab?.url || "";
    if (isEngineTabUrl(tabUrl) && !engineWindowWanted) {
      console.info(
        "[PVHMC Slash] ignoring ready from unsolicited OCR engine tab"
      );
      void dismissLeftoverEngineWindows();
      sendResponse({ ok: true });
      return false;
    }
    markHostReady();
    sendResponse({ ok: true });
    return false;
  }


  if (msg?.type === "pvh-ensure-ocr") {
    // Inject OCR UI scripts only — do not start the engine host until
    // pvh-ocr-recognize actually runs.
    ensureOcrInjected(sender?.tab?.id)
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  // In-page OCR modal hold — engine stays up while the panel is open, then
  // closes when the last panel / results window is gone.
  if (msg?.type === "pvh-ocr-ui-opened") {
    ocrPanelHoldCount += 1;
    if (closeHostAfterResultsTimer) {
      clearTimeout(closeHostAfterResultsTimer);
      closeHostAfterResultsTimer = null;
    }
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === "pvh-ocr-ui-closed") {
    // In-page panel holds only; results.html uses the port + source:"results".
    if (msg.source !== "results") {
      ocrPanelHoldCount = Math.max(0, ocrPanelHoldCount - 1);
    }
    scheduleCloseHostIfNoResults();
    sendResponse({ ok: true });
    return false;
  }

  if (msg?.type === "pvh-ocr-template") {
    loadIntakeTemplate()
      .then((template) => sendResponse({ ok: true, template }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  if (msg?.type === "pvh-ocr-recognize") {
    runOcrRecognize({
      dataUrl: msg.dataUrl,
      imageKey: msg.imageKey,
      lines: msg.lines,
      profile: msg.profile,
      handwriting: msg.handwriting,
      printed: msg.printed,
      dualVote: msg.dualVote,
      preferEngine: msg.preferEngine
    })
      .then((result) => sendResponse({ ok: true, result }))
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

/**
 * Global hotkey → open slash menu in the focused text field (including
 * Remedyforce / Salesforce iframes).
 */
async function openSlashPaletteInActiveTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });
  if (!tab?.id) return;
  const url = tab.url || "";
  if (
    !url ||
    /^(chrome|chrome-extension|edge|about|devtools|https:\/\/chrome\.google\.com\/webstore)/i.test(
      url
    )
  ) {
    return;
  }

  try {
    await ensureContentScripts(tab.id);
  } catch (err) {
    console.warn("[PVHMC Slash] palette: content scripts unavailable", err);
    return;
  }

  const message = { type: "pvh-open-slash-palette" };
  let focusProbe = [];
  try {
    focusProbe = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      world: "ISOLATED",
      func: () => {
        try {
          return document.hasFocus();
        } catch {
          return false;
        }
      }
    });
  } catch (err) {
    console.warn("[PVHMC Slash] palette: focus probe failed", err);
  }

  const focused = (focusProbe || []).filter((row) => row?.result);
  const frameIds = focused.length
    ? focused.map((row) => row.frameId)
    : [0];

  for (const frameId of frameIds) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, message, { frameId });
      if (res?.ok) return;
      if (res?.error && !res.skipped) {
        console.info("[PVHMC Slash] palette:", res.error);
      }
    } catch {
      /* frame navigated away */
    }
  }
}

chrome.commands?.onCommand?.addListener((command) => {
  if (command !== "open-slash-palette") return;
  void openSlashPaletteInActiveTab();
});
