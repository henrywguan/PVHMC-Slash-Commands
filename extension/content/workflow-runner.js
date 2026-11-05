/**
 * DOM helpers for Chrome-only service-desk workflows.
 */
(function (root) {
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function visible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function normalizeText(s) {
    return String(s || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function accessibleName(el) {
    if (!el) return "";
    return normalizeText(
      el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.getAttribute("placeholder") ||
        el.getAttribute("name") ||
        el.value ||
        el.textContent
    );
  }

  function queryAll(selector, root = document) {
    try {
      return Array.from(root.querySelectorAll(selector));
    } catch {
      return [];
    }
  }

  function findById(id, root = document) {
    if (!id) return null;
    const escaped =
      typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id;
    return (
      root.getElementById(id) ||
      root.querySelector(`#${escaped}`) ||
      root.querySelector(`[id="${id.replace(/"/g, '\\"')}"]`)
    );
  }

  function findByIds(ids, root = document) {
    for (const id of ids || []) {
      const el = findById(id, root);
      if (el) return el;
    }
    return null;
  }

  function findBySelectors(selectors, root = document) {
    for (const sel of selectors || []) {
      const el = queryAll(sel, root).find(visible);
      if (el) return el;
    }
    return null;
  }

  function labelForControl(el) {
    if (!el) return "";
    if (el.id) {
      const byFor = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (byFor) return normalizeText(byFor.textContent);
    }
    const wrap = el.closest("label");
    if (wrap) return normalizeText(wrap.textContent);
    const prev = el.previousElementSibling;
    if (prev && /label|span|div|td|th/i.test(prev.tagName)) {
      return normalizeText(prev.textContent);
    }
    const cell = el.closest("td, th, .slds-form-element, .form-element");
    if (cell) {
      const lab = cell.querySelector("label, .slds-form-element__label");
      if (lab) return normalizeText(lab.textContent);
    }
    return "";
  }

  /** Exact / prefix label match — never "Short Description" for want "Description". */
  function labelMatches(text, wanted) {
    const t = normalizeText(text).toLowerCase().replace(/:$/, "");
    return wanted.some(
      (w) => t === w || t.startsWith(w + " ") || t.startsWith(w + "\n")
    );
  }

  function findByLabel(labels, root = document) {
    const wanted = (labels || []).map((l) => normalizeText(l).toLowerCase());
    if (!wanted.length) return null;

    const candidates = queryAll(
      "input, textarea, select, [contenteditable='true'], [role='combobox'], [role='textbox']",
      root
    ).filter(visible);

    for (const el of candidates) {
      const label = labelForControl(el);
      const name = accessibleName(el);
      if (labelMatches(label, wanted) || labelMatches(name, wanted)) {
        return el;
      }
    }

    for (const labelEl of queryAll("label", root)) {
      if (!labelMatches(labelEl.textContent, wanted)) continue;
      if (labelEl.control && visible(labelEl.control)) return labelEl.control;
      const nested = labelEl.querySelector(
        "input, textarea, select, [contenteditable='true']"
      );
      if (nested && visible(nested)) return nested;
    }
    return null;
  }

  /**
   * Salesforce / Remedyforce-friendly label lookup.
   * Includes hidden textareas (classic Visualforce rich-text backing fields)
   * and td.labelCol / .slds-form-element layouts.
   *
   * @param {string[]} labels
   * @param {ParentNode} [root]
   * @param {{ preferTextarea?: boolean }} [opts]
   */
  function findByLabelDeep(labels, root = document, opts = {}) {
    const wanted = (labels || []).map((l) => normalizeText(l).toLowerCase());
    if (!wanted.length) return null;

    /** @type {{ el: Element, score: number }[]} */
    const hits = [];
    const push = (el, score) => {
      if (!el || el.nodeType !== 1) return;
      hits.push({ el, score });
    };

    const visibleHit = findByLabel(labels, root);
    if (visibleHit) push(visibleHit, 50);

    // Classic Visualforce: labelCol + dataCol on the same row.
    for (const td of queryAll(
      "td.labelCol, th.labelCol, .labelCol, td.label, .pbLabel, .labelCol span",
      root
    )) {
      if (!labelMatches(td.textContent, wanted)) continue;
      const row = td.closest("tr") || td.parentElement;
      const data =
        row?.querySelector?.(
          "td.dataCol, .dataCol, td.dataCol textarea, td.dataCol input"
        ) || null;
      const field =
        (data?.matches?.("textarea, input, select")
          ? data
          : data?.querySelector?.(
              "textarea, input, select, [contenteditable='true']"
            )) || null;
      if (field) push(field, visible(field) ? 70 : 60);
    }

    // SLDS / Lightning form elements.
    for (const wrap of queryAll(
      ".slds-form-element, .slds-form-element__row, .form-element, .slds-page-header__detail-block",
      root
    )) {
      const lab = wrap.querySelector(
        "label, .slds-form-element__label, legend, .slds-form-element__legend"
      );
      if (!lab || !labelMatches(lab.textContent, wanted)) continue;
      const field = wrap.querySelector(
        "textarea, input, select, [contenteditable='true'], [role='textbox']"
      );
      if (field) push(field, visible(field) ? 65 : 55);
    }

    // Any <label for> / wrapping label — allow hidden controls.
    for (const labelEl of queryAll("label", root)) {
      if (!labelMatches(labelEl.textContent, wanted)) continue;
      const control =
        labelEl.control ||
        (labelEl.htmlFor ? findById(labelEl.htmlFor, root) : null) ||
        labelEl.querySelector("textarea, input, select, [contenteditable='true']");
      if (control) push(control, visible(control) ? 58 : 48);
    }

    if (!hits.length) return null;

    // De-dupe, prefer textarea + visible when requested.
    const byEl = new Map();
    for (const hit of hits) {
      const prev = byEl.get(hit.el) || 0;
      let score = Math.max(prev, hit.score);
      if (opts.preferTextarea && hit.el.tagName === "TEXTAREA") score += 15;
      if (visible(hit.el)) score += 5;
      byEl.set(hit.el, score);
    }
    return [...byEl.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  function findByIdSuffix(suffix, root = document) {
    if (!suffix) return null;
    const safe = String(suffix).replace(/"/g, '\\"');
    try {
      const nodes = Array.from(
        (root.querySelectorAll?.(`[id$="${safe}"]`) || [])
      );
      if (!nodes.length) return null;
      if (nodes.length === 1) return nodes[0];
      // Prefer visible or textarea when multiple Visualforce clones exist.
      return (
        nodes.find((n) => visible(n) && n.tagName === "TEXTAREA") ||
        nodes.find((n) => n.tagName === "TEXTAREA") ||
        nodes.find((n) => visible(n)) ||
        nodes[0]
      );
    } catch {
      return null;
    }
  }

  function findButtonByName(names, root = document) {
    const wanted = (names || []).map((n) => normalizeText(n).toLowerCase());
    const nodes = queryAll(
      "button, input[type='button'], input[type='submit'], [role='button'], a.button, .btn",
      root
    );
    for (const el of nodes) {
      if (!visible(el)) continue;
      const name = accessibleName(el).toLowerCase();
      const value = normalizeText(el.value).toLowerCase();
      if (wanted.some((w) => name === w || value === w || name.includes(w))) {
        return el;
      }
    }
    return null;
  }

  function setNativeValue(el, value) {
    if (!el) return false;
    const tag = el.tagName;
    const str = String(value ?? "");

    if (tag === "SELECT") {
      const opts = Array.from(el.options);
      let match = opts.find(
        (o) => normalizeText(o.text).toLowerCase() === str.toLowerCase()
      );
      if (!match) {
        match = opts.find((o) =>
          normalizeText(o.text).toLowerCase().includes(str.toLowerCase())
        );
      }
      if (!match) {
        match = opts.find(
          (o) => normalizeText(o.value).toLowerCase() === str.toLowerCase()
        );
      }
      if (!match) return false;
      el.value = match.value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    if (tag === "INPUT" || tag === "TEXTAREA") {
      const proto =
        tag === "TEXTAREA"
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, "value");
      if (desc?.set) desc.set.call(el, str);
      else el.value = str;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    if (el.isContentEditable) {
      el.focus();
      el.textContent = str;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }

    if ("value" in el) {
      el.value = str;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    return false;
  }

  function click(el) {
    if (!el) return false;
    el.scrollIntoView({ block: "center", inline: "nearest" });
    try {
      el.focus?.();
    } catch {
      /* ignore */
    }
    const rect = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: rect.left + Math.min(rect.width / 2, 12),
      clientY: rect.top + Math.min(rect.height / 2, 12),
      button: 0,
      buttons: 1
    };
    // Pointer events first — Angular Material selects listen to these.
    try {
      el.dispatchEvent(new PointerEvent("pointerdown", opts));
      el.dispatchEvent(new PointerEvent("pointerup", opts));
    } catch {
      /* PointerEvent may be limited in older environments */
    }
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.dispatchEvent(new MouseEvent("click", opts));
    try {
      el.click();
    } catch {
      /* ignore */
    }
    return true;
  }

  function highlight(el, ms = 1600) {
    if (!el) return;
    const prev = el.style.outline;
    const prevOffset = el.style.outlineOffset;
    el.style.outline = "3px solid #a33d5c";
    el.style.outlineOffset = "2px";
    setTimeout(() => {
      el.style.outline = prev;
      el.style.outlineOffset = prevOffset;
    }, ms);
  }

  async function waitFor(fn, timeout = 5000, interval = 50) {
    const start = Date.now();
    let lastErr;
    while (Date.now() - start < timeout) {
      try {
        const result = await fn();
        if (result) return result;
      } catch (err) {
        lastErr = err;
      }
      await sleep(interval);
    }
    if (lastErr) throw lastErr;
    throw new Error("Timed out waiting for page element.");
  }

  async function dismissOkDialogs(names, count = 3, root = document) {
    const labels = names || ["OK", "Ok", "Confirm", "Yes"];
    for (let i = 0; i < count; i++) {
      try {
        const btn = await waitFor(
          () => findButtonByName(labels, root),
          2500,
          100
        );
        click(btn);
        await sleep(400);
      } catch {
        break;
      }
    }
  }

  function keyCodes(key) {
    if (key === "ArrowDown") return 40;
    if (key === "ArrowUp") return 38;
    if (key === "Enter") return 13;
    if (key === "Escape") return 27;
    if (key === " " || key === "Space") return 32;
    return 0;
  }

  function fireKey(el, key, code) {
    const target = el || document.activeElement || document.body;
    const kc = keyCodes(key === "Space" ? " " : key);
    const opts = {
      key: key === "Space" ? " " : key,
      code: code || (key === "Space" ? "Space" : key),
      keyCode: kc,
      which: kc,
      bubbles: true,
      cancelable: true,
      view: window
    };
    try {
      target.focus?.();
    } catch {
      /* ignore */
    }
    for (const type of ["keydown", "keypress", "keyup"]) {
      if (type === "keypress" && kc >= 37 && kc <= 40) continue;
      target.dispatchEvent(new KeyboardEvent(type, opts));
    }
  }

  /** Skip result-grid headers / user rows when hunting dropdown options. */
  function isPlausibleOption(el, control) {
    if (!visible(el)) return false;
    if (el.closest("thead, th, [role='columnheader'], .user-link")) return false;
    if (control) {
      const a = el.getBoundingClientRect();
      const b = control.getBoundingClientRect();
      // Options open near the control — reject distant table cells.
      if (a.top + 40 < b.top) return false;
      if (a.top > b.bottom + 480) return false;
      if (Math.abs(a.left - b.left) > 640) return false;
    }
    return true;
  }

  /**
   * Try to select a filter / combobox option by visible label.
   * Supports native <select>, listbox roles, clickable menu items, and
   * ordered arrow-key navigation (Imprivata AHK style).
   *
   * Success here only means "we attempted a selection" — callers that can
   * read the control label should verify it actually changed.
   *
   * @param {Element} currentControl
   * @param {string} targetLabel
   * @param {ParentNode} [root]
   * @param {{ orderedLabels?: string[], currentLabel?: string }} [opts]
   */
  async function selectNamedOption(
    currentControl,
    targetLabel,
    root = document,
    opts = {}
  ) {
    const target = normalizeText(targetLabel);
    if (!currentControl) return false;

    if (currentControl.tagName === "SELECT") {
      return setNativeValue(currentControl, target);
    }

    try {
      currentControl.focus?.();
    } catch {
      /* ignore */
    }
    click(currentControl);
    await sleep(280);

    // Prefer semantic option selectors + overlay panes (Angular Material).
    const primarySelectors = [
      ".cdk-overlay-pane mat-option",
      ".cdk-overlay-pane [role='option']",
      ".mat-select-panel mat-option",
      ".mat-mdc-select-panel mat-option",
      ".ng-dropdown-panel .ng-option",
      '[role="option"]',
      '[role="menuitem"]',
      '[role="listbox"] [role="option"]',
      "mat-option",
      "md-option",
      ".mat-option",
      ".mat-mdc-option",
      ".md-option",
      ".select2-result",
      ".slds-listbox__option",
      ".dropdown-item",
      ".ui-menu-item",
      ".ng-option"
    ];
    const fallbackSelectors = [
      ".cdk-overlay-pane span",
      ".cdk-overlay-pane div",
      '[role="listbox"] li',
      ".ui-selectonemenu-items li",
      "select option"
    ];

    // Wait briefly for a popup list to appear (Angular/Material portals).
    let match = null;
    const want = target.toLowerCase();
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && !match) {
      const selectors =
        Date.now() + 900 < deadline
          ? primarySelectors
          : primarySelectors.concat(fallbackSelectors);
      for (const sel of selectors) {
        const optsEls = queryAll(sel, document).filter((o) =>
          isPlausibleOption(o, currentControl)
        );
        // Exact label only — includes() was matching result-grid noise.
        match = optsEls.find(
          (o) => normalizeText(o.textContent).toLowerCase() === want
        );
        if (match) break;
      }
      if (!match) await sleep(50);
    }

    if (match) {
      click(match);
      await sleep(280);
      return true;
    }

    // Last resort: synthetic arrows (often ignored by Angular — prefer click).
    const ordered = (opts.orderedLabels || []).map((l) => normalizeText(l));
    const currentLabel = normalizeText(
      opts.currentLabel ||
        accessibleName(currentControl) ||
        readValue(currentControl)
    );
    const currentPos = ordered.findIndex(
      (l) => l.toLowerCase() === currentLabel.toLowerCase()
    );
    const targetPos = ordered.findIndex(
      (l) => l.toLowerCase() === target.toLowerCase()
    );
    if (currentPos >= 0 && targetPos >= 0 && currentPos !== targetPos) {
      const moves = targetPos - currentPos;
      const key = moves > 0 ? "ArrowDown" : "ArrowUp";
      const code = moves > 0 ? "ArrowDown" : "ArrowUp";
      for (let i = 0; i < Math.abs(moves); i++) {
        fireKey(currentControl, key, code);
        await sleep(100);
      }
      fireKey(currentControl, "Enter", "Enter");
      await sleep(280);
      return true;
    }

    // Fallback: type the label into a focused combobox input.
    const active = document.activeElement;
    if (active && (active.tagName === "INPUT" || active.isContentEditable)) {
      setNativeValue(active, target);
      await sleep(150);
      fireKey(active, "Enter", "Enter");
      await sleep(200);
      return true;
    }

    return false;
  }

  function readValue(el) {
    if (!el) return "";
    if (el.tagName === "SELECT") {
      const opt = el.selectedOptions?.[0];
      return normalizeText(opt?.text || el.value);
    }
    if ("value" in el && el.value != null) return String(el.value);
    return normalizeText(el.textContent);
  }

  /** Plain text from inputs / rich-text HTML (strip tags). */
  function plainText(elOrString) {
    let raw =
      typeof elOrString === "string"
        ? elOrString
        : readValue(elOrString) ||
          (elOrString?.innerText != null
            ? String(elOrString.innerText)
            : "");
    raw = String(raw || "").replace(/\u00a0/g, " ");
    if (/</.test(raw)) {
      try {
        const box = document.createElement("div");
        box.innerHTML = raw;
        raw = box.innerText || box.textContent || raw;
      } catch {
        raw = raw.replace(/<[^>]+>/g, " ");
      }
    }
    return normalizeText(raw);
  }

  /**
   * Prefer fields on the active Salesforce / Remedyforce workspace tab.
   * Inactive ticket tabs often stay in the DOM with aria-hidden / slds-hide.
   */
  function workspaceAffinity(el) {
    if (!el || el.nodeType !== 1) return -1000;
    let score = 0;
    let node = el;
    while (node && node.nodeType === 1) {
      const ariaHidden = node.getAttribute?.("aria-hidden");
      if (ariaHidden === "true") score -= 220;
      if (node.hasAttribute?.("hidden")) score -= 220;
      if (node.classList?.contains("slds-hide")) score -= 220;
      if (node.classList?.contains("slds-show")) score += 45;
      if (
        node.classList?.contains("active") ||
        node.classList?.contains("isActive") ||
        node.classList?.contains("selected") ||
        node.classList?.contains("slds-is-active")
      ) {
        score += 40;
      }
      if (node.getAttribute?.("aria-selected") === "true") score += 45;
      const role = (node.getAttribute?.("role") || "").toLowerCase();
      if (role === "tabpanel") {
        if (ariaHidden === "true" || node.classList?.contains("slds-hide")) {
          score -= 260;
        } else {
          score += 70;
        }
      }
      const cls = String(node.className || "");
      if (
        /oneWorkspace|workspaceTab|tabContent|navexWorkspace|split-view|consoleTab/i.test(
          cls
        )
      ) {
        try {
          const st = window.getComputedStyle(node);
          if (st.display === "none" || st.visibility === "hidden") score -= 260;
          else if (node.getBoundingClientRect().width > 0) score += 30;
        } catch {
          /* ignore */
        }
      }
      node = node.parentElement;
    }

    // Nearest sized ancestor that is actually painted / on-screen.
    let p = el.parentElement;
    for (let i = 0; i < 10 && p; i++, p = p.parentElement) {
      try {
        const st = window.getComputedStyle(p);
        if (st.display === "none" || st.visibility === "hidden") {
          score -= 200;
          break;
        }
        const rect = p.getBoundingClientRect();
        if (rect.width > 80 && rect.height > 40) {
          score += 35;
          if (rect.bottom > 0 && rect.top < window.innerHeight) score += 35;
          break;
        }
      } catch {
        break;
      }
    }

    const ae = document.activeElement;
    if (ae && (el === ae || el.contains(ae) || ae.contains?.(el))) score += 55;

    return score;
  }

  function findAllByIdSuffix(suffix, root = document) {
    if (!suffix) return [];
    const safe = String(suffix).replace(/"/g, '\\"');
    try {
      return Array.from(root.querySelectorAll?.(`[id$="${safe}"]`) || []);
    } catch {
      return [];
    }
  }

  root.PvhWorkflowRunner = {
    sleep,
    visible,
    normalizeText,
    accessibleName,
    queryAll,
    findById,
    findByIds,
    findByIdSuffix,
    findAllByIdSuffix,
    findBySelectors,
    findByLabel,
    findByLabelDeep,
    findButtonByName,
    setNativeValue,
    click,
    highlight,
    waitFor,
    dismissOkDialogs,
    selectNamedOption,
    fireKey,
    readValue,
    plainText,
    workspaceAffinity,
    labelForControl
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
