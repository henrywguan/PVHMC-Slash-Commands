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

  /** @type {string|null} */
  let inFlightId = null;
  /** @type {ReturnType<typeof setTimeout>|null} */
  let inFlightClearTimer = null;

  /** Optional overrides from chrome.storage settings.workflowHotkeys */
  let savedHotkeys = null;

  function setHotkeyOverrides(saved) {
    savedHotkeys = saved && typeof saved === "object" ? saved : null;
  }

  function resolveHotkey(e) {
    const api = root.PvhWorkflowHotkeys;
    if (!api?.resolveEvent) return null;
    return api.resolveEvent(e, savedHotkeys);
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

  /** Frame suitability score for SW frame-picking (0 = skip). */
  function score(workflowId) {
    if (String(workflowId).startsWith("imprivata")) {
      return Number(root.PvhImprivataWorkflows?.score?.() || 0);
    }
    if (String(workflowId).startsWith("loa")) {
      return root.PvhLoaWorkflows?.canRunHere?.() ? 50 : 0;
    }
    return 0;
  }

  async function run(workflowId) {
    const entry = WORKFLOWS[workflowId];
    if (!entry) return { handled: false, error: `Unknown workflow: ${workflowId}` };

    // Frames without the target UI must no-op without claiming the lock
    // (background runs executeScript in every frame).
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
    setHotkeyOverrides,
    canRun,
    score,
    run
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
