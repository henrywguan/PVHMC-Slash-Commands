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

    let port;
    try {
      port = chrome.runtime.connectNative(AHK_HOST_NAME);
    } catch (err) {
      resolve({
        ok: false,
        error: err?.message || "Native host not registered. Run native-host\\install-host.ps1."
      });
      return;
    }

    const timer = setTimeout(() => {
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
      resolve({ ok: false, error: "Timed out waiting for AHK host." });
    }, 8000);

    port.onMessage.addListener((msg) => {
      clearTimeout(timer);
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
      resolve(msg && typeof msg === "object" ? msg : { ok: false, error: "Bad host response" });
    });

    port.onDisconnect.addListener(() => {
      clearTimeout(timer);
      const err = chrome.runtime.lastError?.message;
      // onMessage usually resolves first; this catches missing host.
      resolve({
        ok: false,
        error: err || "Disconnected from AHK host (is install-host.ps1 done?)."
      });
    });

    port.postMessage({ action });
  });
}
