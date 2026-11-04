/**
 * Default page hotkeys for Imprivata / LOA workflows (Ctrl+Alt+… like AHK).
 * Shared by Options + content scripts.
 */
(function (root) {
  /** @type {Array<{id:string,label:string,ctrl:boolean,alt:boolean,shift:boolean,key:string}>} */
  const DEFAULTS = [
    {
      id: "imprivata-locate",
      label: "Imprivata: Locate user",
      ctrl: true,
      alt: true,
      shift: false,
      key: "l"
    },
    {
      id: "imprivata-suspend",
      label: "Imprivata: Suspend user",
      ctrl: true,
      alt: true,
      shift: false,
      key: "i"
    },
    {
      id: "imprivata-activate",
      label: "Imprivata: Activate user",
      ctrl: true,
      alt: true,
      shift: false,
      key: "a"
    },
    {
      id: "loa-process",
      label: "LOA: Process ticket",
      ctrl: true,
      alt: true,
      shift: false,
      key: "t"
    },
    {
      id: "loa-validate",
      label: "LOA: Validate only",
      ctrl: true,
      alt: true,
      shift: true,
      key: "t"
    }
  ];

  const MODIFIER_KEYS = new Set([
    "Control",
    "Alt",
    "Shift",
    "Meta",
    "AltGraph",
    "Dead",
    "Process",
    "Unidentified",
    "Escape",
    "Tab",
    "Enter",
    "Backspace",
    "CapsLock",
    "ContextMenu"
  ]);

  /**
   * Physical letter/digit from a keydown.
   * Prefer e.code, then legacy keyCode (Citrix/VDI), never Alt-symbol e.key
   * (Alt+M often reports "µ" instead of "m").
   */
  function keyFromEvent(e) {
    if (!e || e.isComposing) return "";
    if (MODIFIER_KEYS.has(e.key)) return "";

    if (typeof e.code === "string") {
      const letter = /^Key([A-Z])$/.exec(e.code);
      if (letter) return letter[1].toLowerCase();
      const digit = /^Digit([0-9])$/.exec(e.code);
      if (digit) return digit[1];
      const numpad = /^Numpad([0-9])$/.exec(e.code);
      if (numpad) return numpad[1];
    }

    // keyCode/which survive Alt symbol substitution and many remote desktops.
    const kc = Number(e.keyCode || e.which || 0);
    if (kc >= 65 && kc <= 90) return String.fromCharCode(kc).toLowerCase();
    if (kc >= 48 && kc <= 57) return String.fromCharCode(kc);
    if (kc >= 96 && kc <= 105) return String(kc - 96);

    // Last resort: plain ASCII only (ignore µ, accented chars, etc.).
    const raw = String(e.key || "").toLowerCase();
    if (/^[a-z0-9]$/.test(raw)) return raw;
    return "";
  }

  function normalizeKey(raw) {
    const s = String(raw || "")
      .toLowerCase()
      .replace(/^key/, "");
    if (/^[a-z0-9]$/.test(s)) return s;
    // Salvage first ASCII letter/digit if a bad symbol was previously saved.
    const m = /[a-z0-9]/.exec(s);
    return m ? m[0] : "";
  }

  function normalizeBinding(raw, fallback) {
    const base = fallback || { ctrl: true, alt: true, shift: false, key: "" };
    return {
      ctrl: raw?.ctrl !== undefined ? !!raw.ctrl : !!base.ctrl,
      alt: raw?.alt !== undefined ? !!raw.alt : !!base.alt,
      shift: raw?.shift !== undefined ? !!raw.shift : !!base.shift,
      key: normalizeKey(raw?.key != null ? raw.key : base.key)
    };
  }

  /** Merge saved overrides onto defaults (by workflow id). */
  function mergeBindings(saved) {
    const map = saved && typeof saved === "object" ? saved : {};
    return DEFAULTS.map((row) => {
      const binding = normalizeBinding(map[row.id], row);
      return { ...row, ...binding };
    });
  }

  function formatBinding(b) {
    const parts = [];
    if (b.ctrl) parts.push("Ctrl");
    if (b.alt) parts.push("Alt");
    if (b.shift) parts.push("Shift");
    parts.push(String(b.key || "?").toUpperCase());
    return parts.join("+");
  }

  /** Resolve a keydown event against the merged binding list. */
  function resolveEvent(e, saved) {
    if (e.metaKey) return null;
    const key = keyFromEvent(e);
    if (!key) return null;

    for (const row of mergeBindings(saved)) {
      if (!row.key) continue;
      if (!!row.ctrl !== !!e.ctrlKey) continue;
      if (!!row.alt !== !!e.altKey) continue;
      if (!!row.shift !== !!e.shiftKey) continue;
      if (row.key !== key) continue;
      return row.id;
    }
    return null;
  }

  function tipFor(workflowId) {
    if (String(workflowId).startsWith("imprivata")) {
      return "Imprivata UI not found. Open Identity Governance (Users search), reload the tab if you just updated the extension, then try again.";
    }
    if (String(workflowId).startsWith("loa")) {
      return "LOA fields not found. Open a Remedyforce LOA ticket with Description + Short Description visible.";
    }
    return "This workflow is not available on the current page.";
  }

  root.PvhWorkflowHotkeys = {
    DEFAULTS,
    mergeBindings,
    formatBinding,
    keyFromEvent,
    normalizeKey,
    resolveEvent,
    tipFor
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
