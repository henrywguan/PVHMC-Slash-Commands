/**
 * MV3 service worker — seed samples, inject OCR UI, offscreen Tesseract,
 * tab capture, and popup → tab OCR open.
 */

import { seedIfEmpty } from "./lib/storage.js";

// Keep in sync with manifest.json content_scripts (classic script order).
const CONTENT_JS = [
  "lib/form-fields.js",
  "lib/expand.js",
  "lib/workflow-hotkeys.js",
  "content/form-modal.js",
  "content/workflow-ui.js",
  "content/workflow-runner.js",
  "content/workflows/selectors.js",
  "content/workflows/imprivata.js",
  "content/workflows/loa.js",
  "content/workflow-bridge.js",
  "content/content.js"
];

const CONTENT_CSS = [
  "content/content.css",
  "content/form-modal.css",
  "content/workflow.css",
  "content/ocr-panel.css"
];

const WORKFLOW_COMMAND_IDS = new Set([
  "imprivata-locate",
  "imprivata-suspend",
  "imprivata-activate",
  "loa-process",
  "loa-validate"
]);

/**
 * Injected into the page isolated world. Tesseract itself runs offscreen —
 * never in the host page (Workers are blocked on xd.pvhmc.org / Salesforce).
 */
const OCR_FILES = [
  "lib/ocr-template.js",
  "lib/clipboard-image.js",
  "lib/ocr-engine.js",
  "content/ocr-panel.js"
];

const OFFSCREEN_URL = "ocr/offscreen.html";
const OCR_READY_TIMEOUT_MS = 10000;
const OCR_ACK_TIMEOUT_MS = 8000;
const OCR_JOB_TIMEOUT_MS = 90000;

let intakeTemplatePromise = null;
let offscreenCreating = null;
/** True after the offscreen page has loaded and registered its port listener. */
let offscreenReady = false;
let offscreenReadyWaiters = [];
/**
 * In-memory OCR image park. Offscreen documents (and some content contexts)
 * can have chrome.storage undefined/ partial — never rely on session alone
 * for the SW → offscreen handoff.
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

async function hasOffscreenDocument() {
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
    });
    return contexts.length > 0;
  }
  // Chrome 114–115 fallback
  if (chrome.offscreen.hasDocument) {
    return chrome.offscreen.hasDocument();
  }
  return false;
}

function markOffscreenReady() {
  offscreenReady = true;
  const waiters = offscreenReadyWaiters;
  offscreenReadyWaiters = [];
  waiters.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
}

function waitOffscreenReady(timeoutMs = OCR_READY_TIMEOUT_MS) {
  if (offscreenReady) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      offscreenReadyWaiters = offscreenReadyWaiters.filter((fn) => fn !== onReady);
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
    offscreenReadyWaiters.push(onReady);
  });
}

async function closeOffscreen() {
  offscreenReady = false;
  try {
    if (await hasOffscreenDocument()) {
      await chrome.offscreen.closeDocument();
    }
  } catch {
    /* ignore */
  }
}

/**
 * Ask a live offscreen document to confirm its listener is up.
 * Used after SW restart when the document may still exist but ready was lost.
 */
function pingOffscreen() {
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
      finish(reject, new Error("OCR offscreen did not respond to ping."));
    }, 2500);

    port.onMessage.addListener((msg) => {
      if (msg?.type === "pong" && msg.id === id) finish(resolve);
    });
    port.onDisconnect.addListener(() => {
      if (settled) return;
      finish(reject, new Error(chrome.runtime.lastError?.message || "OCR ping failed."));
    });
    try {
      port.postMessage({ type: "ping", id });
    } catch (err) {
      finish(reject, err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function ensureOffscreen() {
  if (await hasOffscreenDocument()) {
    if (offscreenReady) return;
    try {
      await pingOffscreen();
      markOffscreenReady();
      return;
    } catch {
      // Stale / half-loaded document — recreate.
      await closeOffscreen();
    }
  }

  if (offscreenCreating) {
    await offscreenCreating;
    if (!offscreenReady) await waitOffscreenReady();
    return;
  }

  offscreenReady = false;
  offscreenCreating = (async () => {
    try {
      await chrome.offscreen.createDocument({
        url: OFFSCREEN_URL,
        reasons: ["WORKERS"],
        justification:
          "Run on-device Tesseract OCR in the extension origin; host pages block extension Workers."
      });
    } catch (err) {
      const msg = err?.message || String(err);
      if (!/already exists|only a single offscreen/i.test(msg)) throw err;
    } finally {
      offscreenCreating = null;
    }
  })();
  await offscreenCreating;
  await waitOffscreenReady();
}

function recognizeOverPort({ imageKey, dataUrl }) {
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
          // Ask offscreen to terminate Tesseract before we drop the port.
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
        // Nuclear option: closing the offscreen doc kills hung wasm Workers
        // that otherwise freeze other Chrome tabs (Page Unresponsive).
        void closeOffscreen();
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
      // Host is already ready (ensureOffscreen). Send the image with the
      // recognize message so we cannot lose a follow-up push to a race.
      const payload = dataUrl || ocrImageBag.get(imageKey) || null;
      port.postMessage({
        type: "recognize",
        id,
        imageKey: imageKey || null,
        dataUrl: payload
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

async function runOffscreenRecognize({ dataUrl, imageKey }) {
  if (!dataUrl && !imageKey) {
    throw new Error("OCR image missing — try the snip again.");
  }

  const parked = await parkOcrImage(dataUrl, imageKey);
  let lastErr;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await ensureOffscreen();
      const result = await recognizeOverPort({
        imageKey: parked.imageKey,
        dataUrl: parked.dataUrl
      });
      forgetOcrImage(parked.imageKey);
      return result;
    } catch (err) {
      lastErr = err;
      // Keep memory park for retries; refresh session copy if possible.
      ocrImageBag.set(parked.imageKey, parked.dataUrl);
      await writeSessionKey(parked.imageKey, parked.dataUrl);
      if (!isTransientOcrStartError(err) && attempt === 0) {
        // One recovery: tear down a stuck offscreen host, then retry once.
        await closeOffscreen();
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      if (!isTransientOcrStartError(err)) break;
      await closeOffscreen();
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
    // Warm the offscreen OCR host so the first recognize is faster.
    void ensureOffscreen().catch(() => {});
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

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await allowSessionStorageInContentScripts();
    await chrome.storage.local.remove(["updateCheck", "githubUpdateToken"]);
    const samples = await loadSampleCommands();
    await seedIfEmpty(samples);
    console.info("[PVHMC Slash] seeded sample commands");
  } catch (err) {
    console.error("[PVHMC Slash] seed failed", err);
  }
});

// Service worker restarts also need the session access level.
void allowSessionStorageInContentScripts();


async function toastInTopFrame(tabId, message, kind = "error") {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: "ISOLATED",
      func: (msg, k) => {
        const ui = globalThis.PvhWorkflowUi;
        if (ui?.toast) ui.toast(msg, k, 6500);
        else console.warn("[PVHMC Slash]", msg);
      },
      args: [message, kind]
    });
  } catch (err) {
    console.warn("[PVHMC Slash] top-frame toast failed", err);
  }
}

async function workflowTipInTab(tabId, workflowId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: "ISOLATED",
      func: (id) =>
        globalThis.PvhWorkflowHotkeys?.tipFor?.(id) ||
        "This workflow is not available on the current page.",
      args: [workflowId]
    });
    return result;
  } catch {
    return null;
  }
}

async function runWorkflowInTab(tabId, workflowId) {
  if (tabId == null) throw new Error("No active tab for workflow.");
  await ensureContentScripts(tabId);

  // Score every frame, then run only in the best match (avoids multi-modal races
  // and prefers the iframe that actually has Imprivata search UI).
  const probes = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    world: "ISOLATED",
    func: (id) => {
      const bridge = globalThis.PvhWorkflowBridge;
      if (!bridge) {
        return {
          score: 0,
          href: location.href,
          title: document.title,
          error: "Workflow bridge missing — reload the tab."
        };
      }
      return {
        score: Number(bridge.score?.(id) || 0),
        href: location.href,
        title: document.title
      };
    },
    args: [workflowId]
  });

  let best = null;
  for (const row of probes || []) {
    const score = Number(row?.result?.score || 0);
    // Prefer higher score; on ties keep the later frame (often the focused
    // workspace iframe) instead of always sticking to the first ticket.
    if (
      !best ||
      score > best.score ||
      (score === best.score && score > 0 && row.frameId >= best.frameId)
    ) {
      best = { frameId: row.frameId, score, ...row.result };
    }
  }

  if (!best || best.score <= 0) {
    const tip =
      (await workflowTipInTab(tabId, workflowId)) ||
      "This workflow is not available on the current page.";
    await toastInTopFrame(tabId, tip, "error");
    return { handled: false, ok: false, toasted: true };
  }

  const [runRow] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [best.frameId] },
    world: "ISOLATED",
    func: async (id) => {
      const bridge = globalThis.PvhWorkflowBridge;
      if (!bridge?.run) {
        return { handled: false, error: "Workflow bridge missing — reload the tab." };
      }
      return bridge.run(id);
    },
    args: [workflowId]
  });

  const result = runRow?.result || { handled: false, ok: false };
  if (!result.handled) {
    const tip =
      result.error ||
      (await workflowTipInTab(tabId, workflowId)) ||
      "This workflow is not available on the current page.";
    await toastInTopFrame(tabId, tip, "error");
    return { ...result, toasted: true, frameId: best.frameId, score: best.score };
  }
  return { ...result, frameId: best.frameId, score: best.score };
}

async function activeTabId() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0]?.id ?? null;
}

if (chrome.commands?.onCommand) {
  chrome.commands.onCommand.addListener((command) => {
    if (!WORKFLOW_COMMAND_IDS.has(command)) return;
    (async () => {
      try {
        const tabId = await activeTabId();
        const result = await runWorkflowInTab(tabId, command);
        if (!result?.handled) {
          console.info(
            "[PVHMC Slash] workflow not applicable on this page:",
            command
          );
        }
      } catch (err) {
        console.error("[PVHMC Slash] workflow command failed", command, err);
      }
    })();
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "pvh-ocr-offscreen-ready") {
    markOffscreenReady();
    sendResponse({ ok: true });
    return false;
  }

  if (msg?.type === "pvh-run-workflow") {
    const tabId = sender?.tab?.id;
    const workflowId = msg.workflowId;
    (async () => {
      try {
        const id = tabId ?? (await activeTabId());
        const result = await runWorkflowInTab(id, workflowId);
        sendResponse(result || { handled: false });
      } catch (err) {
        sendResponse({
          handled: false,
          ok: false,
          error: err?.message || String(err)
        });
      }
    })();
    return true;
  }

  if (msg?.type === "pvh-ensure-ocr") {
    ensureOcrInjected(sender?.tab?.id)
      .then(() => {
        void ensureOffscreen().catch(() => {});
        sendResponse({ ok: true });
      })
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

  if (msg?.type === "pvh-ocr-recognize") {
    runOffscreenRecognize({ dataUrl: msg.dataUrl, imageKey: msg.imageKey })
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
