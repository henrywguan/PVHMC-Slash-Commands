/**
 * Slash-command content script for Remedyforce / Salesforce text fields.
 */
(() => {
  const FF = globalThis.PvhSlashFormFields;
  const Expand = globalThis.PvhSlashExpand;
  const Modal = globalThis.PvhSlashFormModal;

  let commands = [];
  let settings = { trigger: "/", enabled: true };
  let menuEl = null;
  let activeEditable = null;
  let query = "";
  let selectedIndex = 0;

  function loadState() {
    chrome.storage.local.get(["commands", "settings"], (data) => {
      commands = Array.isArray(data.commands) ? data.commands : [];
      settings = { trigger: "/", enabled: true, ...(data.settings || {}) };
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.commands) commands = changes.commands.newValue || [];
    if (changes.settings)
      settings = { trigger: "/", enabled: true, ...changes.settings.newValue };
  });

  loadState();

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

  function filtered() {
    const q = query.toLowerCase();
    return commands
      .filter((c) => {
        if (!q) return true;
        return (
          c.shortcut.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          (c.category || "").toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }

  function renderMenu(anchorRect) {
    const menu = ensureMenu();
    const items = filtered();
    if (!items.length) {
      menu.hidden = true;
      return;
    }
    selectedIndex = Math.min(selectedIndex, items.length - 1);
    menu.innerHTML = items
      .map(
        (c, i) => `<button type="button" class="pvh-slash-item${
          i === selectedIndex ? " is-active" : ""
        }" data-id="${c.id}">
        <span class="sc">${escapeHtml(c.shortcut)}</span>
        <span class="nm">${escapeHtml(c.name)}</span>
        <span class="cat">${escapeHtml(c.category || "")}</span>
      </button>`
      )
      .join("");

    menu.querySelectorAll(".pvh-slash-item").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const cmd = commands.find((c) => c.id === btn.dataset.id);
        if (cmd) void runCommand(cmd);
      });
    });

    const top = Math.min(
      (anchorRect?.bottom || 80) + 6,
      window.innerHeight - 280
    );
    const left = Math.min(anchorRect?.left || 24, window.innerWidth - 360);
    menu.style.top = `${Math.max(8, top)}px`;
    menu.style.left = `${Math.max(8, left)}px`;
    menu.hidden = false;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getTriggerMatch(el) {
    if (!Expand.isEditable(el)) return null;
    const trigger = settings.trigger || "/";

    if ("value" in el && typeof el.selectionStart === "number") {
      const pos = el.selectionStart;
      const before = el.value.slice(0, pos);
      const m = before.match(new RegExp(`(?:^|\\s)(${escapeReg(trigger)}[^\\s]*)$`));
      if (!m) return null;
      return { token: m[1], replaceLength: m[1].length };
    }

    if (el.isContentEditable) {
      const sel = el.ownerDocument.getSelection();
      if (!sel || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      if (!range.collapsed || range.startContainer.nodeType !== Node.TEXT_NODE)
        return null;
      const text = range.startContainer.textContent || "";
      const before = text.slice(0, range.startOffset);
      const m = before.match(new RegExp(`(?:^|\\s)(${escapeReg(trigger)}[^\\s]*)$`));
      if (!m) return null;
      return { token: m[1], replaceLength: m[1].length };
    }
    return null;
  }

  function escapeReg(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  async function runCommand(cmd) {
    const el = activeEditable;
    const match = el ? getTriggerMatch(el) : null;
    hideMenu();
    if (!el || !match) return;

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
    Expand.insertAtCaret(el, text, match.replaceLength);
  }

  function caretRect(el) {
    if (!el) return null;
    if (el.getBoundingClientRect) {
      const r = el.getBoundingClientRect();
      return { left: r.left, bottom: Math.min(r.top + 28, r.bottom), top: r.top };
    }
    return null;
  }

  function onKeyDown(e) {
    if (!settings.enabled) return;
    const el = Expand.deepestEditable(e.target);
    if (!el) return;
    activeEditable = el;

    const menuOpen = menuEl && !menuEl.hidden;
    if (menuOpen) {
      const items = filtered();
      if (e.key === "Escape") {
        e.preventDefault();
        hideMenu();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
        renderMenu(caretRect(el));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        selectedIndex = Math.max(selectedIndex - 1, 0);
        renderMenu(caretRect(el));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        if (items[selectedIndex]) {
          e.preventDefault();
          void runCommand(items[selectedIndex]);
        }
        return;
      }
    }

    // Defer until the character is in the field.
    requestAnimationFrame(() => {
      const match = getTriggerMatch(el);
      if (!match) {
        hideMenu();
        return;
      }
      query = match.token.slice((settings.trigger || "/").length);
      renderMenu(caretRect(el));
    });
  }

  function onBlur() {
    // Delay so menu mousedown can fire first.
    setTimeout(hideMenu, 150);
  }

  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("blur", onBlur, true);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "pvh-ping") {
      sendResponse({ ok: true, commands: commands.length });
      return true;
    }
    if (msg?.type === "pvh-list-commands") {
      sendResponse({ commands });
      return true;
    }
  });
})();
