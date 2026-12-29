/**
 * Confirmation feedback for saving a shortcut: one reusable toast plus a
 * short ding synthesized with Web Audio. Neither may ever throw into the
 * caller's save flow.
 */

const TOAST_DURATION_MS = 4000;
const MIN_REPEAT_GAP_MS = 250;

/* —— Sound —— */

let audioCtx = null;
let activeVoice = null;
let lastDingAt = -Infinity;

// Bell-like partials over a C6 fundamental: [ratio, peak gain, decay seconds].
const DING_HZ = 1046.5;
const DING_PARTIALS = [
  [1, 0.14, 0.7],
  [2, 0.04, 0.4],
  [2.76, 0.018, 0.22],
  [5.4, 0.006, 0.1]
];

function getAudioContext() {
  if (audioCtx && audioCtx.state !== "closed") return audioCtx;
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx) return null;
  audioCtx = new Ctx();
  activeVoice = null;
  return audioCtx;
}

function ringDing(ctx) {
  const now = ctx.currentTime;
  if (activeVoice) {
    // Fade the previous ding so rapid saves don't stack up and clip.
    activeVoice.gain.setTargetAtTime(0, now, 0.015);
  }

  const voice = ctx.createGain();
  voice.connect(ctx.destination);
  activeVoice = voice;

  let playing = DING_PARTIALS.length;
  for (const [ratio, peak, decay] of DING_PARTIALS) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = DING_HZ * ratio;
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    osc.connect(env);
    env.connect(voice);
    osc.onended = () => {
      env.disconnect();
      if (--playing === 0) {
        voice.disconnect();
        if (activeVoice === voice) activeVoice = null;
      }
    };
    osc.start(now);
    osc.stop(now + decay + 0.02);
  }
}

async function playDing() {
  try {
    const requestedAt = performance.now();
    if (requestedAt - lastDingAt < MIN_REPEAT_GAP_MS) return;
    lastDingAt = requestedAt;
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state !== "running") await ctx.resume();
    // Skip a ding that was held back too long to still match the save.
    if (ctx.state === "running" && performance.now() - requestedAt < 1000) {
      ringDing(ctx);
    }
  } catch (err) {
    console.warn("[PVHMC] save sound unavailable", err);
  }
}

/* —— Toast —— */

const toast = document.getElementById("save-toast");
const card = toast.querySelector(".save-toast-card");
const shortcutEl = document.getElementById("save-toast-shortcut");
const nameEl = document.getElementById("save-toast-name");
const statusEl = document.getElementById("save-toast-status");

let hideTimer = 0;
let announceTimer = 0;
let remainingMs = TOAST_DURATION_MS;
let startedAt = 0;
let hovered = false;
let focused = false;
let returnFocusTo = null;
let pending = null;
let waitingForModal = false;

const isOpen = () => toast.matches(":popover-open");
const isPaused = () => hovered || focused;

function stopTimer() {
  if (!hideTimer) return;
  clearTimeout(hideTimer);
  hideTimer = 0;
  remainingMs = Math.max(0, remainingMs - (performance.now() - startedAt));
}

function syncTimer() {
  stopTimer();
  toast.classList.toggle("is-paused", isPaused());
  if (isOpen() && !isPaused()) {
    startedAt = performance.now();
    hideTimer = setTimeout(hideToast, remainingMs);
  }
}

function hideToast() {
  stopTimer();
  if (isOpen()) toast.hidePopover();
}

function afterClose() {
  stopTimer();
  clearTimeout(announceTimer);
  hovered = false;
  focused = false;
  statusEl.textContent = "";
  toast.classList.remove("is-in", "is-repeat", "is-paused");
}

toast.addEventListener("beforetoggle", (e) => {
  if (e.newState !== "closed") return;
  if (toast.contains(document.activeElement)) {
    const target =
      returnFocusTo?.isConnected && returnFocusTo !== document.body
        ? returnFocusTo
        : document.getElementById("save-command");
    target?.focus({ preventScroll: true });
  }
  afterClose();
});

toast.addEventListener("pointerenter", () => {
  hovered = true;
  syncTimer();
});
toast.addEventListener("pointerleave", () => {
  hovered = false;
  syncTimer();
});
toast.addEventListener("focusin", (e) => {
  if (!toast.contains(e.relatedTarget)) returnFocusTo = e.relatedTarget;
  focused = true;
  syncTimer();
});
toast.addEventListener("focusout", (e) => {
  if (toast.contains(e.relatedTarget)) return;
  focused = false;
  syncTimer();
});

function announce(message) {
  // Wait a moment so the new popover is in the accessibility tree, and clear
  // the live region first so an identical repeat message is announced again.
  clearTimeout(announceTimer);
  statusEl.textContent = "";
  announceTimer = setTimeout(() => {
    if (typeof toast.ariaNotify === "function") {
      try {
        toast.ariaNotify(message);
        return;
      } catch {
        // Fall through to the live region.
      }
    }
    statusEl.textContent = message;
  }, 100);
}

function showToast(command) {
  const repeat = isOpen();
  shortcutEl.textContent = command.shortcut;
  nameEl.textContent = command.name;

  stopTimer();
  remainingMs = TOAST_DURATION_MS;
  toast.style.setProperty("--save-toast-duration", `${TOAST_DURATION_MS}ms`);
  if (!repeat) toast.showPopover();

  // Restart the entrance and countdown animations for every save.
  toast.classList.remove("is-in", "is-repeat");
  void card.offsetWidth;
  toast.classList.add("is-in");
  toast.classList.toggle("is-repeat", repeat);
  syncTimer();

  announce(`Shortcut saved: ${command.shortcut}, ${command.name}`);
}

function deliver(command) {
  // A toast behind or above a modal dialog would be missed or inert.
  const modal = document.querySelector("dialog[open]");
  if (modal) {
    if (!waitingForModal) {
      waitingForModal = true;
      modal.addEventListener(
        "close",
        () => {
          waitingForModal = false;
          const next = pending;
          pending = null;
          if (next) notifySaved(next);
        },
        { once: true }
      );
    }
    pending = command;
    return;
  }
  try {
    showToast(command);
  } catch (err) {
    console.warn("[PVHMC] save toast unavailable", err);
  }
  playDing();
}

/** Confirm a successful shortcut save. `command` needs `shortcut` and `name`. */
export function notifySaved(command) {
  try {
    deliver({ shortcut: command.shortcut, name: command.name });
  } catch (err) {
    console.warn("[PVHMC] save feedback failed", err);
  }
}

/** Remove any earlier confirmation, e.g. when a later save fails. */
export function dismissSaveToast() {
  try {
    pending = null;
    hideToast();
  } catch (err) {
    console.warn("[PVHMC] could not hide save toast", err);
  }
}
