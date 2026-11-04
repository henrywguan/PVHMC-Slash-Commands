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

  function normalizeBinding(raw, fallback) {
    const base = fallback || { ctrl: true, alt: true, shift: false, key: "" };
    const key = String(raw?.key || base.key || "")
      .toLowerCase()
      .replace(/^key/, "")
      .slice(0, 1);
    return {
      ctrl: raw?.ctrl !== undefined ? !!raw.ctrl : !!base.ctrl,
      alt: raw?.alt !== undefined ? !!raw.alt : !!base.alt,
      shift: raw?.shift !== undefined ? !!raw.shift : !!base.shift,
      key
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
    const codeKey =
      typeof e.code === "string" && e.code.startsWith("Key")
        ? e.code.slice(3).toLowerCase()
        : "";
    const key = codeKey || String(e.key || "").toLowerCase().slice(0, 1);
    if (!key || key.length !== 1) return null;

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
      return "Open Imprivata Identity Governance and click into the search page (or its iframe), then try again.";
    }
    if (String(workflowId).startsWith("loa")) {
      return "Open a Remedyforce LOA ticket with Description + Short Description visible, then try again.";
    }
    return "This workflow is not available on the current page.";
  }

  root.PvhWorkflowHotkeys = {
    DEFAULTS,
    mergeBindings,
    formatBinding,
    resolveEvent,
    tipFor
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
