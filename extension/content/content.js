/**
 * Slash-command content script for Remedyforce / Salesforce text fields.
 * Type "/" (or configured trigger) then keep typing to filter shortcuts.
 * OCR stack loads on demand when /ocr runs.
 */
(() => {
  // Safe to reinject after extension reload (background scripting path).
  if (globalThis.__pvhSlashCommandsLoaded) return;
  globalThis.__pvhSlashCommandsLoaded = true;

  const FF = globalThis.PvhSlashFormFields;
  const Expand = globalThis.PvhSlashExpand;
  const Modal = globalThis.PvhSlashFormModal;

  const BUILTIN_COMMANDS = [
    {
      id: "builtin-ocr",
      name: "OCR intake checklist",
      shortcut: "/ocr",
      builtin: "ocr"
    },
    {
      id: "builtin-imprivata-locate",
      name: "Imprivata Locate User",
      shortcut: "/ilocate",
      builtin: "imprivata-locate"
    },
    {
      id: "builtin-imprivata-suspend",
      name: "Imprivata Suspend User",
      shortcut: "/isuspend",
      builtin: "imprivata-suspend"
    },
    {
      id: "builtin-imprivata-activate",
      name: "Imprivata Activate User",
      shortcut: "/iactivate",
      builtin: "imprivata-activate"
    },
    {
      id: "builtin-loa-process",
      name: "LOA Process Ticket",
      shortcut: "/loafill",
      builtin: "loa-process"
    },
    {
      id: "builtin-loa-validate",
      name: "LOA Validate Ticket",
      shortcut: "/loacheck",
      builtin: "loa-validate"
    }
  ];

  const WORKFLOW_BUILTINS = new Set([
    "imprivata-locate",
    "imprivata-suspend",
    "imprivata-activate",
    "loa-process",
    "loa-validate"
  ]);

  let userCommands = [];
  let settings = { trigger: "/", enabled: true };
  let menuEl = null;
  let activeEditable = null;
  let query = "";
  let selectedIndex = 0;
  let ocrLoadPromise = null;
  let workflowBusy = false;

  function allCommands() {
    const shortcuts = new Set(
      BUILTIN_COMMANDS.map((c) => c.shortcut.toLowerCase())
    );
    return [
      ...BUILTIN_COMMANDS,
      ...userCommands.filter(
        (c) => !shortcuts.has(String(c.shortcut || "").toLowerCase())
      )
    ];
  }

  function applyWorkflowHotkeys(settingsObj) {
    globalThis.PvhWorkflowBridge?.setHotkeyOverrides?.(
      settingsObj?.workflowHotkeys || null
    );
  }

  function loadState() {
    chrome.storage.local.get(["commands", "settings"], (data) => {
      userCommands = Array.isArray(data.commands) ? data.commands : [];
      settings = { trigger: "/", enabled: true, ...(data.settings || {}) };
      applyWorkflowHotkeys(settings);
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.commands) userCommands = changes.commands.newValue || [];
    if (changes.settings) {
      settings = { trigger: "/", enabled: true, ...changes.settings.newValue };
      applyWorkflowHotkeys(settings);
    }
  });

  loadState();

  /**
   * Ask the service worker to inject OCR scripts into this isolated world.
   * Page CSP (e.g. Salesforce / Remedyforce) blocks content-script fetch() of
   * extension URLs with "Failed to fetch" — scripting.executeScript does not.
   */
  function ensureOcrLoaded() {
    if (globalThis.PvhOcrPanel) return Promise.resolve();
    if (ocrLoadPromise) return ocrLoadPromise;
    ocrLoadPromise = (async () => {
      const res = await chrome.runtime.sendMessage({ type: "pvh-ensure-ocr" });
      if (!res?.ok) {
        throw new Error(res?.error || "Failed to load OCR");
      }
      if (!globalThis.PvhOcrPanel) {
        throw new Error("OCR panel failed to load");
      }
    })().catch((err) => {
      ocrLoadPromise = null;
      throw err;
    });
    return ocrLoadPromise;
  }

  function ensureMenu() {
    if (menuEl) return menuEl;
    menuEl = document.createElement("div");
    menuEl.className = "pvh-slash-menu";
    menuEl.hidden = true;
    menuEl.setAttribute("data-pvh-slash", "menu");
    document.documentElement.appendChild(menuEl);
    return menuEl;
  }

  function hideMenu() {
    if (menuEl) menuEl.hidden = true;
    query = "";
    selectedIndex = 0;
  }

  function escapeReg(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function filtered() {
    const q = query.toLowerCase().trim();
    const trigger = (settings.trigger || "/").toLowerCase();

    const scored = allCommands()
      .map((c) => {
        const shortcut = String(c.shortcut || "").toLowerCase();
        const name = String(c.name || "").toLowerCase();
        const body = shortcut.startsWith(trigger)
          ? shortcut.slice(trigger.length)
          : shortcut.replace(/^\//, "");

        if (!q) return { c, score: 1 };

        let score = 0;
        if (body.startsWith(q)) score = 3;
        else if (shortcut.startsWith(trigger + q)) score = 3;
        else if (body.includes(q)) score = 2;
        else if (name.includes(q)) score = 1;
        return { c, score };
      })
      .filter((row) => row.score > 0)
      .sort(
        (a, b) => b.score - a.score || a.c.shortcut.localeCompare(b.c.shortcut)
      );

    return scored.map((row) => row.c).slice(0, 12);
  }

  function renderMenu(anchorRect) {
    const menu = ensureMenu();
    const items = filtered();
    const trigger = settings.trigger || "/";

    if (!items.length) {
      if (query) {
        menu.innerHTML = `<div class="pvh-slash-empty">No shortcuts match “${escapeHtml(
          trigger + query
        )}”</div>`;
        positionMenu(menu, anchorRect);
        menu.hidden = false;
        return;
      }
      menu.hidden = true;
      return;
    }

    selectedIndex = Math.min(Math.max(selectedIndex, 0), items.length - 1);
    menu.innerHTML = items
      .map(
        (c, i) => `<button type="button" class="pvh-slash-item${
          i === selectedIndex ? " is-active" : ""
        }" data-id="${escapeHtml(c.id)}">
        <span class="sc">${escapeHtml(c.shortcut)}</span>
        <span class="nm">${escapeHtml(c.name)}</span>
      </button>`
      )
      .join("");

    menu.querySelectorAll(".pvh-slash-item").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const cmd = allCommands().find((c) => c.id === btn.dataset.id);
        if (cmd) void runCommand(cmd);
      });
    });

    positionMenu(menu, anchorRect);
    menu.hidden = false;
  }

  function positionMenu(menu, anchorRect) {
    const top = Math.min(
      (anchorRect?.bottom || 80) + 6,
      window.innerHeight - 280
    );
    const left = Math.min(anchorRect?.left || 24, window.innerWidth - 360);
    menu.style.top = `${Math.max(8, top)}px`;
    menu.style.left = `${Math.max(8, left)}px`;
  }

  function getTriggerMatch(el) {
    if (!Expand.isEditable(el)) return null;
    const trigger = settings.trigger || "/";

    if ("value" in el && typeof el.selectionStart === "number") {
      const pos = el.selectionStart;
      const before = el.value.slice(0, pos);
      return matchTriggerToken(before, trigger);
    }

    if (el.isContentEditable) {
      const before = textBeforeCaret(el);
      if (before == null) return null;
      return matchTriggerToken(before, trigger);
    }
    return null;
  }

  function matchTriggerToken(before, trigger) {
    const m = before.match(
      new RegExp(`(?:^|[\\s\\u00A0])(${escapeReg(trigger)}[^\\s\\u00A0]*)$`)
    );
    if (!m) return null;
    return { token: m[1], replaceLength: m[1].length };
  }

  function textBeforeCaret(el) {
    const sel = el.ownerDocument.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return null;
    try {
      const range = sel.getRangeAt(0).cloneRange();
      range.selectNodeContents(el);
      range.setEnd(sel.anchorNode, sel.anchorOffset);
      return range.toString().slice(-200);
    } catch {
      return null;
    }
  }

  async function runWorkflow(workflowId, { fromSlash = false } = {}) {
    const Bridge = globalThis.PvhWorkflowBridge;
    if (!Bridge?.run) {
      return { handled: false, error: "Workflow bridge not loaded." };
    }
    if (workflowBusy) {
      globalThis.PvhWorkflowUi?.toast?.(
        "A workflow is already running.",
        "info"
      );
      return { handled: true, ok: false };
    }
    workflowBusy = true;
    try {
      return await Bridge.run(workflowId);
    } finally {
      workflowBusy = false;
    }
  }

  /**
   * @param {object} cmd
   * @param {{ requireTrigger?: boolean }} [opts]
   *   requireTrigger=false allows hotkey / chrome.commands invocation
   *   without a focused slash token.
   */
  async function runCommand(cmd, opts = {}) {
    const requireTrigger = opts.requireTrigger !== false;
    const el = activeEditable || Expand.deepestEditable(document.activeElement);
    const match = el ? getTriggerMatch(el) : null;
    hideMenu();

    if (WORKFLOW_BUILTINS.has(cmd.builtin)) {
      if (requireTrigger) {
        if (!el || !match) return;
        Expand.insertAtCaret(el, "", match.replaceLength);
      }
      const result = await runWorkflow(cmd.builtin, { fromSlash: requireTrigger });
      if (requireTrigger && result && result.handled === false) {
        const tip =
          cmd.builtin.startsWith("imprivata")
            ? "Open the Imprivata Identity Governance page first."
            : "Open a Remedyforce LOA ticket with Description + Short Description visible.";
        globalThis.PvhWorkflowUi?.toast?.(tip, "error");
      }
      return;
    }

    if (!el || !match) return;

    // OCR only works in the top frame — keep the typed trigger if we bail out.
    if (cmd.builtin === "ocr") {
      if (window !== window.top) {
        alert(
          "OCR region capture works on the top-level page. Click into the main page and run /ocr again."
        );
        return;
      }
      Expand.insertAtCaret(el, "", match.replaceLength);
      try {
        await ensureOcrLoaded();
        await globalThis.PvhOcrPanel.open({ insertTarget: el });
      } catch (err) {
        console.error(err);
        alert(`OCR unavailable: ${err.message || err}`);
      }
      return;
    }

    Expand.insertAtCaret(el, "", match.replaceLength);

    const compiled = FF.compileBody(cmd.body || "");
    let values = {};
    if (FF.hasFormFields(compiled)) {
      const { fields } = FF.extractFields(compiled);
      const collected = await Modal.promptFormFields({
        name: cmd.name,
        fields
      });
      if (!collected) return;
      values = collected;
    }

    const text = await FF.applyValuesAsync(compiled, values);
    Expand.insertAtCaret(el, text, 0);
  }

  function caretRect(el) {
    if (!el) return null;
    try {
      if (el.isContentEditable) {
        const sel = el.ownerDocument.getSelection();
        if (sel && sel.rangeCount) {
          const rect = sel.getRangeAt(0).getBoundingClientRect();
          if (rect && (rect.width || rect.height || rect.top)) {
            return {
              left: rect.left,
              bottom: rect.bottom,
              top: rect.top
            };
          }
        }
      }
    } catch {
      /* fall through */
    }
    if (el.getBoundingClientRect) {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        bottom: Math.min(r.top + 28, r.bottom),
        top: r.top
      };
    }
    return null;
  }

  /** Exact shortcut body match (e.g. typed /hg → fire /hg immediately). */
  function findExactShortcutMatch(q) {
    const needle = String(q || "").toLowerCase().trim();
    if (!needle) return null;
    const trigger = (settings.trigger || "/").toLowerCase();
    return (
      allCommands().find((c) => {
        const shortcut = String(c.shortcut || "").toLowerCase();
        const body = shortcut.startsWith(trigger)
          ? shortcut.slice(trigger.length)
          : shortcut.replace(/^\//, "");
        return (
          body === needle ||
          shortcut === trigger + needle ||
          shortcut === `/${needle}`
        );
      }) || null
    );
  }

  function updateMenuFromEditable(el) {
    if (!el || !settings.enabled) return;
    activeEditable = el;
    const match = getTriggerMatch(el);
    if (!match) {
      hideMenu();
      return;
    }
    const trigger = settings.trigger || "/";
    const nextQuery = match.token.slice(trigger.length);
    if (nextQuery !== query) selectedIndex = 0;
    query = nextQuery;

    const exact = findExactShortcutMatch(query);
    if (exact) {
      void runCommand(exact);
      return;
    }

    renderMenu(caretRect(el));
  }

  function resolveWorkflowHotkey(e) {
    const Bridge = globalThis.PvhWorkflowBridge;
    const fromBridge = Bridge?.resolveHotkey?.(e);
    if (fromBridge) return fromBridge;

    // Fallback if helpers failed to load — still catch AHK-style Ctrl+Alt combos.
    if (!e.ctrlKey || !e.altKey || e.metaKey) return null;
    const code =
      globalThis.PvhWorkflowHotkeys?.keyFromEvent?.(e) ||
      (typeof e.code === "string" && /^Key[A-Z]$/.test(e.code)
        ? e.code.slice(3).toLowerCase()
        : "");
    if (code === "l" && !e.shiftKey) return "imprivata-locate";
    if (code === "i" && !e.shiftKey) return "imprivata-suspend";
    if (code === "a" && !e.shiftKey) return "imprivata-activate";
    if (code === "t") return e.shiftKey ? "loa-validate" : "loa-process";
    return null;
  }

  function onKeyDown(e) {
    // Workflow hotkeys (Ctrl+Alt+…) — always route via the service worker so the
    // Imprivata/LOA iframe that owns the UI can run even if focus is on the shell.
    const workflowId = resolveWorkflowHotkey(e);
    if (workflowId) {
      const t = e.target;
      if (
        t &&
        typeof t.closest === "function" &&
        t.closest(
          "[data-pvh-slash='modal'], [data-pvh-slash='workflow-alert'], [data-pvh-slash='workflow-picker']"
        )
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      // Immediate local feedback so the keypress is never silent.
      globalThis.PvhWorkflowUi?.toast?.(
        "PVHMC: starting workflow…",
        "info",
        1800
      );

      if (!chrome?.runtime?.id) {
        globalThis.PvhWorkflowUi?.toast?.(
          "Extension context invalidated — reload this tab.",
          "error"
        );
        return;
      }

      chrome.runtime.sendMessage(
        { type: "pvh-run-workflow", workflowId },
        (res) => {
          if (chrome.runtime.lastError) {
            globalThis.PvhWorkflowUi?.toast?.(
              chrome.runtime.lastError.message || "Workflow failed to start.",
              "error"
            );
            return;
          }
          // Service worker already toasts on the top frame when nothing handled.
          if (res?.toasted) return;
          if (!res?.handled) {
            const tip =
              globalThis.PvhWorkflowHotkeys?.tipFor?.(workflowId) ||
              "Workflow not available on this page.";
            globalThis.PvhWorkflowUi?.toast?.(tip, "error");
            return;
          }
          if (res.ok === false && res.error) {
            globalThis.PvhWorkflowUi?.toast?.(res.error, "error");
          }
        }
      );
      return;
    }

    if (!settings.enabled) return;

    const el = Expand.deepestEditable(e.target);
    if (!el) return;
    activeEditable = el;

    const menuOpen = menuEl && !menuEl.hidden;
    if (!menuOpen) return;

    const items = filtered();
    if (e.key === "Escape") {
      e.preventDefault();
      hideMenu();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length) {
        selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
        renderMenu(caretRect(el));
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) {
        selectedIndex = Math.max(selectedIndex - 1, 0);
        renderMenu(caretRect(el));
      }
      return;
    }
    if ((e.key === "Enter" || e.key === "Tab") && items[selectedIndex]) {
      e.preventDefault();
      void runCommand(items[selectedIndex]);
    }
  }

  function onInput(e) {
    if (!settings.enabled) return;
    const el = Expand.deepestEditable(e.target);
    if (!el) return;
    updateMenuFromEditable(el);
  }

  function onBlur(e) {
    const next = e.relatedTarget;
    if (next && menuEl && menuEl.contains(next)) return;
    setTimeout(() => {
      if (menuEl && !menuEl.hidden) {
        const active = document.activeElement;
        if (active && menuEl.contains(active)) return;
        if (active && Expand.deepestEditable(active) === activeEditable) {
          updateMenuFromEditable(activeEditable);
          return;
        }
      }
      hideMenu();
    }, 150);
  }

  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("input", onInput, true);
  document.addEventListener("blur", onBlur, true);

  /**
   * Popup / toolbar can open OCR. Ignore in iframes so Remedyforce child
   * frames do not answer first with a false error (all_frames content scripts).
   */
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    // Workflow hotkeys are handled by the service worker (all-frames inject).
    // Do not handle pvh-run-workflow here — every frame would race the SW.
    if (msg?.type === "pvh-run-workflow") return;

    if (msg?.type !== "pvh-open-ocr") return;
    if (window !== window.top) return;
    (async () => {
      let imageKey = msg.imageKey || null;
      try {
        let imageSource = msg.imageSource || null;
        if (imageKey) {
          const bag = await chrome.storage.session.get(imageKey);
          imageSource = bag[imageKey] || null;
          await chrome.storage.session.remove(imageKey);
          imageKey = null;
          if (!imageSource) {
            throw new Error(
              "Clipboard image expired — snip with Win+Shift+S again, then retry."
            );
          }
        }
        await ensureOcrLoaded();
        const el = Expand.deepestEditable(document.activeElement);
        await globalThis.PvhOcrPanel.open({
          insertTarget: el,
          startRegion: !!msg.startRegion,
          fromClipboard: !!msg.fromClipboard,
          imageSource
        });
        sendResponse({ ok: true });
      } catch (err) {
        if (imageKey) {
          await chrome.storage.session.remove(imageKey).catch(() => {});
        }
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    })();
    return true;
  });
})();


