/**
 * Dispatches Imprivata / LOA workflows from hotkeys, slash builtins, or SW.
 */
(function (root) {
  const WORKFLOWS = {
    "imprivata-locate": {
      id: "imprivata-locate",
      run: () => root.PvhImprivataWorkflows.locateUser()
    },
    "imprivata-suspend": {
      id: "imprivata-suspend",
      run: () => root.PvhImprivataWorkflows.suspendUser()
    },
    "imprivata-activate": {
      id: "imprivata-activate",
      run: () => root.PvhImprivataWorkflows.activateUser()
    },
    "loa-process": {
      id: "loa-process",
      run: () => root.PvhLoaWorkflows.process()
    },
    "loa-validate": {
      id: "loa-validate",
      run: () => root.PvhLoaWorkflows.validateOnly()
    }
  };

  /** @type {Map<string, string>} */
  const HOTKEYS = new Map([
    ["i", "imprivata-suspend"], // Ctrl+Alt+I
    ["a", "imprivata-activate"], // Ctrl+Alt+A
    ["l", "imprivata-locate"], // Ctrl+Alt+L
    ["t", "loa-process"] // Ctrl+Alt+T (Shift → loa-validate)
  ]);

  /** @type {string|null} */
  let inFlightId = null;
  /** @type {ReturnType<typeof setTimeout>|null} */
  let inFlightClearTimer = null;

  function resolveHotkey(e) {
    if (!e.ctrlKey || !e.altKey || e.metaKey) return null;
    const key = String(e.key || "").toLowerCase();
    if (key === "t") return e.shiftKey ? "loa-validate" : "loa-process";
    if (e.shiftKey) return null;
    return HOTKEYS.get(key) || null;
  }

  function canRun(workflowId) {
    if (String(workflowId).startsWith("imprivata")) {
      return !!root.PvhImprivataWorkflows?.canRunHere?.();
    }
    if (String(workflowId).startsWith("loa")) {
      return !!root.PvhLoaWorkflows?.canRunHere?.();
    }
    return false;
  }

  async function run(workflowId) {
    const entry = WORKFLOWS[workflowId];
    if (!entry) return { handled: false, error: `Unknown workflow: ${workflowId}` };

    // Frames without the target UI must no-op without claiming the lock
    // (chrome.commands runs executeScript in every frame).
    if (!canRun(workflowId)) return { handled: false };

    // Dedupe content-script hotkey + chrome.commands in the same frame.
    if (inFlightId === workflowId) {
      return { handled: true, ok: true, deduped: true };
    }
    inFlightId = workflowId;
    if (inFlightClearTimer) clearTimeout(inFlightClearTimer);

    try {
      const result = await entry.run();
      return result || { handled: false };
    } catch (err) {
      return {
        handled: true,
        ok: false,
        error: err?.message || String(err)
      };
    } finally {
      inFlightClearTimer = setTimeout(() => {
        if (inFlightId === workflowId) inFlightId = null;
        inFlightClearTimer = null;
      }, 800);
    }
  }

  root.PvhWorkflowBridge = {
    WORKFLOWS,
    resolveHotkey,
    canRun,
    run
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
