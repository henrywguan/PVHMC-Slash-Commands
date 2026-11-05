/**
 * AHK Native Messaging bridge (sketch — not wired yet).
 *
 * Phase 1: background.js will call connectNative() for Imprivata/LOA actions
 * when the host is installed. Until then, Chrome DOM workflows remain default.
 *
 * Host name: com.pvhmc.slash.ahk
 * Docs: docs/ahk-bridge.md
 */

export const AHK_HOST_NAME = "com.pvhmc.slash.ahk";

/** @typedef {"imprivata-locate"|"imprivata-suspend"|"imprivata-activate"|"loa-process"|"loa-validate"} AhkAction */

/**
 * @param {AhkAction} action
 * @returns {Promise<{ ok: boolean, error?: string, started?: boolean }>}
 */
export function runAhkAction(action) {
  return new Promise((resolve) => {
    if (!chrome?.runtime?.connectNative) {
      resolve({ ok: false, error: "Native Messaging API unavailable." });
      return;
    }

    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        port?.disconnect();
      } catch {
        /* ignore */
      }
      resolve(result);
    };

    let port;
    let timer = setTimeout(() => {
      done({ ok: false, error: "Timed out waiting for AHK host." });
    }, 8000);

    try {
      port = chrome.runtime.connectNative(AHK_HOST_NAME);
    } catch (err) {
      done({
        ok: false,
        error: err?.message || "Native host not registered. Run native-host\\install-host.ps1."
      });
      return;
    }

    port.onMessage.addListener((msg) => {
      done(
        msg && typeof msg === "object"
          ? msg
          : { ok: false, error: "Bad host response" }
      );
    });

    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message;
      // onMessage usually wins; this catches a missing / crashed host.
      done({
        ok: false,
        error: err || "Disconnected from AHK host (is install-host.ps1 done?)."
      });
    });

    port.postMessage({ action });
  });
}
