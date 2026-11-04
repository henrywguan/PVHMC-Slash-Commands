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
      r.accessibleName(el),
      r.readValue(el),
      r.labelForControl(el),
      r.normalizeText(el.textContent)
    ];
    for (const raw of candidates) {
      const name = r.normalizeText(raw);
      if (!name) continue;
      const hit = s.filterLabels.find(
        (label) => name.toLowerCase() === String(label).toLowerCase()
      );
      if (hit) return hit;
    }
    return "";
  }

  function getFilterControl() {
    const r = R();
    const s = Sel();
    const searchBox = getSearchBox();

    const pool = r
      .queryAll(
        "select, [role='combobox'], [role='listbox'], button, [role='button'], a, span, div, input"
      )
      .filter((node) => r.visible(node) && filterLabelOf(node));

    if (!pool.length) {
      for (const label of s.filterLabels) {
        const byLabel = r.findByLabel([label]);
        if (byLabel) return byLabel;
      }
      return null;
    }

    // Prefer the control nearest the search box (same toolbar).
    if (searchBox) {
      const sRect = searchBox.getBoundingClientRect();
      pool.sort((a, b) => {
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        const ada =
          Math.abs(ar.top - sRect.top) + Math.abs(ar.left - sRect.left);
        const bda =
          Math.abs(br.top - sRect.top) + Math.abs(br.left - sRect.left);
        return ada - bda;
      });
    }
    return pool[0];
  }

  async function readCurrentFilter() {
    return filterLabelOf(getFilterControl()) || lastFilter || "";
  }

  async function selectFilter(target) {
    const r = R();
    const s = Sel();
    const want = String(target).toLowerCase();

    for (let attempt = 0; attempt < 3; attempt++) {
      const control = getFilterControl();
      if (!control) {
        throw new Error("Imprivata search filter dropdown not found.");
      }

      const current = filterLabelOf(control) || lastFilter;
      if (current && current.toLowerCase() === want) {
        lastFilter = target;
        return true;
      }

      // Same ordered list the AHK script used (Down/Up from current position).
      await r.selectNamedOption(control, target, document, {
        orderedLabels: s.filterLabels,
        currentLabel: current || lastFilter || s.filterLabels[0]
      });
      await r.sleep(400);

      const after = await readCurrentFilter();
      if (after && after.toLowerCase() === want) {
        lastFilter = target;
        return true;
      }

      // Close a stuck menu, then retry — never type into the wrong filter.
      r.fireKey(getFilterControl() || control, "Escape", "Escape");
      await r.sleep(220);
      if (after) lastFilter = after;
    }

    throw new Error(
      `Failed selecting filter: ${target} (still on "${(await readCurrentFilter()) || "unknown"}")`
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
      // One filter switch only: Last name is more selective than First name.
      // Previously we typed First→Search→Last; if Last failed to switch, the
      // shared search box overwrote "Henry" with "guan" while still on First.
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
