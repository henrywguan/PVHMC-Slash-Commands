/**
 * Imprivata Identity Governance workflows (Locate / Suspend / Activate).
 * Ported from Imprivata-v3.ahk — Chrome DOM only.
 */
(function (root) {
  const R = () => root.PvhWorkflowRunner;
  const Ui = () => root.PvhWorkflowUi;
  const Modal = () => root.PvhSlashFormModal;
  const Sel = () => root.PvhWorkflowSelectors.imprivata;

  let running = false;
  /** Last successfully selected search filter (helps arrow-nav after UI refresh). */
  let lastFilter = "";

  function isImprivataHost() {
    const host = String(location.hostname || "").toLowerCase();
    const patterns = Sel().hostPatterns || [];
    return patterns.some((p) => host.includes(String(p).toLowerCase()));
  }

  function titleLooksLikeImprivata() {
    const t = String(document.title || "").toLowerCase();
    return (
      t.includes("imprivata") ||
      t.includes("identity governance") ||
      t.includes("identitygovernance")
    );
  }

  function bodyHintText() {
    try {
      return String(document.body?.innerText || "").slice(0, 4000);
    } catch {
      return "";
    }
  }

  /** @param {string|null} hintText precomputed innerText, or null to read body; skip body when "". */
  function hasFilterControl(hintText) {
    const r = R();
    const s = Sel();
    for (const label of s.filterLabels) {
      const el = r.findByLabel([label]);
      if (el) return true;
      const named = r
        .queryAll("select, [role='combobox'], button, [role='button']")
        .find(
          (node) =>
            r.visible(node) &&
            r.normalizeText(r.accessibleName(node)).toLowerCase() ===
              label.toLowerCase()
        );
      if (named) return true;
    }
    if (hintText === "") return false;
    const text = (hintText ?? bodyHintText()).toLowerCase();
    return s.filterLabels.some((label) =>
      text.includes(String(label).toLowerCase())
    );
  }

  function hasSearchUi(hintText) {
    const r = R();
    const s = Sel();
    if (r.queryAll(s.userLink).some(r.visible)) return true;
    if (r.findBySelectors(s.searchInputCandidates)) return true;
    if (r.queryAll(s.suspendButton).some(r.visible)) return true;
    if (r.queryAll(s.activateButton).some(r.visible)) return true;
    if (r.findButtonByName(s.searchButtonNames) && hasFilterControl(hintText)) {
      return true;
    }
    const text = (hintText ?? bodyHintText()).toLowerCase();
    if (text.includes("type a search value")) return true;
    if (text.includes("employee number") && text.includes("search")) return true;
    return false;
  }

  /**
   * Higher score wins when the service worker picks a frame.
   * Host/title-only scores still allow the prompt to open on PVHMC IG.
   */
  function score() {
    const hostHit = isImprivataHost();
    const titleHit = titleLooksLikeImprivata();
    let n = 0;
    if (hostHit) n += 45;
    if (titleHit) n += 25;

    const r = R();
    const s = Sel();
    if (r.queryAll(s.userLink).some(r.visible)) return n + 100;
    if (r.queryAll(s.suspendButton).some(r.visible)) n += 80;
    if (r.queryAll(s.activateButton).some(r.visible)) n += 80;
    if (r.findBySelectors(s.searchInputCandidates)) n += 70;
    if (r.findButtonByName(s.searchButtonNames)) n += 40;

    // One innerText read max for hint-based bonuses.
    if (n < 70 || hostHit || titleHit) {
      const hint = bodyHintText().toLowerCase();
      if (hasFilterControl(hint)) n += 40;
      if (hint.includes("type a search value")) n += 50;
    } else if (hasFilterControl("")) {
      n += 40;
    }
    return n;
  }

  function canRunHere() {
    // Prefer real UI; also allow known IG hosts so Alt+L is never silent.
    if (isImprivataHost() || titleLooksLikeImprivata()) return true;
    return hasSearchUi();
  }

  function getSearchBox() {
    const r = R();
    const s = Sel();
    const bySel = r.findBySelectors(s.searchInputCandidates);
    if (bySel) return bySel;
    return r.findByLabel(["Type a search value", "Search value", "Search"]);
  }

  function getSearchButton() {
    return R().findButtonByName(Sel().searchButtonNames);
  }

  function filterLabelOf(el) {
    const r = R();
    const s = Sel();
    if (!el) return "";
    const candidates = [
      r.readValue(el),
      r.accessibleName(el),
      r.labelForControl(el),
      r.normalizeText(el.textContent)
    ];
    for (const raw of candidates) {
      const name = r.normalizeText(raw);
      if (!name) continue;
      const lower = name.toLowerCase();
      // Exact match first (avoid "Employee Number" vs "Employee ID" confusion).
      const exact = s.filterLabels.find(
        (label) => lower === String(label).toLowerCase()
      );
      if (exact) return exact;
      // mat-select often appends icons / caret to the visible value.
      const prefixed = s.filterLabels.find((label) => {
        const l = String(label).toLowerCase();
        return lower.startsWith(l + " ") || lower.startsWith(l + "\n");
      });
      if (prefixed) return prefixed;
    }
    return "";
  }

  function isFilterTrigger(el) {
    const r = R();
    if (!el || !r.visible(el)) return false;
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (role === "option" || role === "menuitem" || role === "columnheader") {
      return false;
    }
    if (
      el.closest(
        "thead, th, [role='columnheader'], [role='listbox'], .cdk-overlay-container, .cdk-overlay-pane, .mat-select-panel, .mat-mdc-select-panel, .ng-dropdown-panel, .user-link"
      )
    ) {
      return false;
    }
    return true;
  }

  function getFilterControl() {
    const r = R();
    const s = Sel();
    const searchBox = getSearchBox();

    const preferred = r
      .queryAll(
        "select, [role='combobox'], [aria-haspopup='listbox'], [aria-haspopup='true'], mat-select, .mat-select, .mat-mdc-select, ng-select, .ui-selectonemenu"
      )
      .filter((node) => {
        if (!isFilterTrigger(node)) return false;
        if (filterLabelOf(node)) return true;
        const name = r.accessibleName(node);
        return /search|filter|criteria/i.test(name);
      });

    const labeled = r
      .queryAll("button, [role='button'], a, span, div, input")
      .filter((node) => {
        if (!isFilterTrigger(node)) return false;
        if (!filterLabelOf(node)) return false;
        // Avoid giant containers that merely contain the label somewhere.
        const text = r.normalizeText(node.textContent);
        return text.length > 0 && text.length < 48;
      });

    const pool = [...preferred, ...labeled].filter(
      (node, i, arr) => arr.indexOf(node) === i
    );

    if (!pool.length) {
      for (const label of s.filterLabels) {
        const byLabel = r.findByLabel([label]);
        if (byLabel && isFilterTrigger(byLabel)) return byLabel;
      }
      return null;
    }

    const scoreNode = (node) => {
      let score = 0;
      const tag = node.tagName;
      const role = (node.getAttribute("role") || "").toLowerCase();
      if (tag === "SELECT" || tag === "MAT-SELECT" || tag === "NG-SELECT") {
        score += 80;
      }
      if (role === "combobox") score += 70;
      if (node.getAttribute("aria-haspopup")) score += 40;
      if (filterLabelOf(node)) score += 30;
      if (searchBox) {
        const sRect = searchBox.getBoundingClientRect();
        const nRect = node.getBoundingClientRect();
        const dist =
          Math.abs(nRect.top - sRect.top) + Math.abs(nRect.left - sRect.left);
        score += Math.max(0, 120 - dist);
      }
      return score;
    };

    pool.sort((a, b) => scoreNode(b) - scoreNode(a));
    return pool[0];
  }

  function readCurrentFilter() {
    return filterLabelOf(getFilterControl()) || lastFilter || "";
  }

  /**
   * Find a visible dropdown option with an exact filter label.
   * Angular Material / ng-select render options in overlay panes — synthetic
   * Arrow keys are ignored, so we must click a real node.
   */
  function findFilterOption(label, control) {
    const r = R();
    const want = String(label).toLowerCase();
    const overlayRoots = r
      .queryAll(
        ".cdk-overlay-pane, .mat-select-panel, .mat-mdc-select-panel, .ng-dropdown-panel, .ui-selectonemenu-panel, [role='listbox']"
      )
      .filter(r.visible);
    const roots = overlayRoots.length ? overlayRoots : [document];

    /** @type {Element[]} */
    const matches = [];
    for (const root of roots) {
      const nodes = r.queryAll(
        "mat-option, .mat-option, .mat-mdc-option, [role='option'], [role='menuitem'], .ng-option, .ui-selectonemenu-item, li, span, div, button, a",
        root
      );
      for (const el of nodes) {
        if (!r.visible(el)) continue;
        if (el === control || (control && control.contains(el))) continue;
        if (el.closest("thead, th, [role='columnheader'], .user-link")) continue;
        if (r.normalizeText(el.textContent).toLowerCase() !== want) continue;
        if (control) {
          const a = el.getBoundingClientRect();
          const b = control.getBoundingClientRect();
          if (a.top + 40 < b.top) continue;
          if (a.top > b.bottom + 520) continue;
        }
        matches.push(el);
      }
    }
    if (!matches.length) return null;
    // Prefer the smallest (leaf-most) hit so we click the option, not a wrapper.
    matches.sort((a, b) => {
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      return ar.width * ar.height - br.width * br.height;
    });
    return matches[0];
  }

  async function selectFilter(target) {
    const r = R();
    const s = Sel();
    const want = String(target).toLowerCase();

    for (let attempt = 0; attempt < 4; attempt++) {
      const control = getFilterControl();
      if (!control) {
        throw new Error("Imprivata search filter dropdown not found.");
      }

      const current = filterLabelOf(control) || lastFilter;
      if (current && current.toLowerCase() === want) {
        lastFilter = target;
        return true;
      }

      // Dismiss a stuck overlay before retrying.
      if (attempt > 0) {
        r.fireKey(document.activeElement || document.body, "Escape", "Escape");
        await r.sleep(180);
      }

      r.click(control);
      await r.sleep(320);

      // Click the real option node (Angular ignores synthetic ArrowDown).
      let option = findFilterOption(target, control);
      if (!option) {
        // Wait briefly for the overlay to paint.
        const deadline = Date.now() + 1600;
        while (Date.now() < deadline && !option) {
          await r.sleep(50);
          option = findFilterOption(target, control);
        }
      }

      if (option) {
        r.click(option);
        await r.sleep(350);
      } else {
        // Fallback: generic helper (may still fail on IG — verification below).
        await r.selectNamedOption(control, target, document, {
          orderedLabels: s.filterLabels,
          currentLabel: current || lastFilter || s.filterLabels[0]
        });
        await r.sleep(350);
      }

      const after = readCurrentFilter();
      if (after && after.toLowerCase() === want) {
        lastFilter = target;
        return true;
      }
      if (after) lastFilter = after;
    }

    throw new Error(
      `Failed selecting filter: ${target} (still on "${readCurrentFilter() || "unknown"}"). Open the filter dropdown and confirm it shows First name / Last name / Employee Number.`
    );
  }

  async function setSearchValue(value) {
    const r = R();
    const box = getSearchBox();
    if (!box) throw new Error('Search box ("Type a search value") not found.');
    box.focus();
    await r.sleep(80);
    if (!r.setNativeValue(box, value)) {
      throw new Error("Could not set search value.");
    }
    await r.sleep(80);
  }

  async function clickSearch() {
    const r = R();
    const btn = getSearchButton();
    if (!btn) throw new Error("Search button not found.");
    r.click(btn);
  }

  async function waitForUserResults(timeout = 5000) {
    const r = R();
    const s = Sel();
    return r.waitFor(() => {
      const links = r.queryAll(s.userLink).filter(r.visible);
      return links.length ? links : null;
    }, timeout);
  }

  async function promptSearchCriteria(actionTitle) {
    const ModalApi = Modal();
    if (!ModalApi?.promptFormFields) {
      throw new Error("Form modal unavailable.");
    }

    const searchType = await ModalApi.promptFormFields({
      name: actionTitle || "Search User",
      subtitle: "Choose how you want to search:",
      submitLabel: "Continue",
      fields: [
        {
          fieldType: "dropdown",
          fieldName: "Search by",
          options: [
            { name: "Full Name", content: "FullName" },
            { name: "Employee ID", content: "EmployeeID" }
          ]
        }
      ]
    });
    if (!searchType) return null;

    if (searchType["Search by"] === "FullName") {
      const nameForm = await ModalApi.promptFormFields({
        name: actionTitle || "Imprivata Locate User",
        subtitle: "Enter the associate’s full name.",
        submitLabel: "Continue",
        fields: [
          {
            fieldType: "text",
            fieldName: "Full Name",
            defaultValue: ""
          }
        ]
      });
      if (!nameForm) return null;
      const fullName = String(nameForm["Full Name"] || "").trim();
      const parts = fullName.split(/\s+/).filter(Boolean);
      if (parts.length < 2) {
        await Ui().alertModal({
          title: actionTitle || "Imprivata",
          message: "Please enter at least a First and Last Name."
        });
        return null;
      }
      return {
        searchType: "FullName",
        firstName: parts[0],
        lastName: parts[parts.length - 1],
        fullName
      };
    }

    const idForm = await ModalApi.promptFormFields({
      name: actionTitle || "Imprivata Locate User",
      subtitle: "Enter the employee ID / Emp#.",
      submitLabel: "Continue",
      fields: [
        {
          fieldType: "text",
          fieldName: "Employee ID",
          defaultValue: ""
        }
      ]
    });
    if (!idForm) return null;
    const employeeID = String(idForm["Employee ID"] || "").trim();
    if (!employeeID) return null;
    return { searchType: "EmployeeID", employeeID };
  }

  async function runSearch(criteria) {
    const r = R();
    if (criteria.searchType === "FullName") {
      // Two-pass on the shared search box — only type after the filter
      // label is verified so we never overwrite First name with Last name.
      await selectFilter("First name");
      await setSearchValue(criteria.firstName);
      await clickSearch();
      try {
        await waitForUserResults(5000);
      } catch {
        // First-name-only can be empty; still refine by last name.
      }
      await r.sleep(450);

      await selectFilter("Last name");
      await setSearchValue(criteria.lastName);
      await clickSearch();
      await r.sleep(80);
      const links = await waitForUserResults(6000);
      const first = String(criteria.firstName || "").toLowerCase();
      if (!first || !links?.length) return links;
      const refined = links.filter((el) =>
        r.normalizeText(el.textContent).toLowerCase().includes(first)
      );
      return refined.length ? refined : links;
    }

    await selectFilter("Employee Number");
    await setSearchValue(criteria.employeeID);
    await clickSearch();
    await r.sleep(50);
    return waitForUserResults(6000);
  }

  async function pickUserLink(links) {
    const r = R();
    const UiApi = Ui();
    if (!links.length) {
      throw new Error("No user results found.");
    }
    if (links.length === 1) {
      r.highlight(links[0]);
      return links[0];
    }
    const labels = links.map(
      (el, i) => r.normalizeText(el.textContent) || `User ${i + 1}`
    );
    const idx = await UiApi.promptPickList({
      title: "Select User",
      message: "Multiple matching users found. Select the correct account:",
      items: labels,
      confirmLabel: "Select"
    });
    if (idx == null) return null;
    const chosen = links[idx];
    r.highlight(chosen);
    return chosen;
  }

  function findActionButton(actionPrefix) {
    const r = R();
    const s = Sel();
    const selector =
      actionPrefix === "userListItemSuspendButton"
        ? s.suspendButton
        : actionPrefix === "userListItemActivateButton"
          ? s.activateButton
          : `[id*="${actionPrefix}"]`;

    const byId = r.queryAll(selector).find(r.visible);
    if (byId) return byId;

    const buttons = r.queryAll("button, [role='button'], a, input[type='button']");
    for (const btn of buttons) {
      if (!r.visible(btn)) continue;
      const id = btn.id || "";
      const name = r.accessibleName(btn).toLowerCase();
      if (id.includes(actionPrefix)) return btn;
      if (
        actionPrefix.includes("Suspend") &&
        (name === "suspend" || name.includes("suspend"))
      ) {
        return btn;
      }
      if (
        actionPrefix.includes("Activate") &&
        (name === "activate" || name.includes("activate"))
      ) {
        return btn;
      }
    }
    return null;
  }

  async function locateUser() {
    if (!canRunHere()) return { handled: false };
    if (running) {
      Ui().toast("An Imprivata workflow is already running.", "info");
      return { handled: true };
    }
    running = true;
    lastFilter = "";
    try {
      const criteria = await promptSearchCriteria("Imprivata Locate User");
      if (!criteria) return { handled: true };

      const links = await runSearch(criteria);
      const chosen = await pickUserLink(links);
      if (!chosen) return { handled: true };

      const name = R().normalizeText(chosen.textContent) || "(unnamed)";
      await Ui().alertModal({
        title: "User located",
        message: `User located:\n\n${name}`
      });
      return { handled: true, ok: true };
    } catch (err) {
      await Ui().alertModal({
        title: "Imprivata Locate failed",
        message: err?.message || String(err)
      });
      return { handled: true, ok: false };
    } finally {
      running = false;
    }
  }

  async function processUserAction(actionName, actionPrefix) {
    if (!canRunHere()) return { handled: false };
    if (running) {
      Ui().toast("An Imprivata workflow is already running.", "info");
      return { handled: true };
    }
    running = true;
    lastFilter = "";
    try {
      const criteria = await promptSearchCriteria(`Imprivata ${actionName} User`);
      if (!criteria) return { handled: true };

      await runSearch(criteria);

      const actionBtn = await R().waitFor(
        () => findActionButton(actionPrefix),
        5000
      );
      R().highlight(actionBtn);
      R().click(actionBtn);
      await R().dismissOkDialogs(Sel().okButtonNames, 3);

      await Ui().alertModal({
        title: `Imprivata ${actionName}`,
        message: `User ${String(actionName).toLowerCase()} completed successfully.`
      });
      return { handled: true, ok: true };
    } catch (err) {
      await Ui().alertModal({
        title: `Imprivata ${actionName} failed`,
        message: err?.message || String(err)
      });
      return { handled: true, ok: false };
    } finally {
      running = false;
    }
  }

  async function suspendUser() {
    return processUserAction("Suspend", "userListItemSuspendButton");
  }

  async function activateUser() {
    return processUserAction("Activate", "userListItemActivateButton");
  }

  root.PvhImprivataWorkflows = {
    canRunHere,
    score,
    locateUser,
    suspendUser,
    activateUser
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
