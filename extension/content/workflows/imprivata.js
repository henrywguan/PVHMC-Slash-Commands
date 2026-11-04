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
      return String(document.body?.innerText || "").slice(0, 8000);
    } catch {
      return "";
    }
  }

  function hasFilterControl() {
    const r = R();
    const s = Sel();
    for (const label of s.filterLabels) {
      const el = r.findByLabel([label]);
      if (el) return true;
      const named = r
        .queryAll("button, [role='button'], [role='combobox'], select, a, span")
        .find(
          (node) =>
            r.visible(node) &&
            r.normalizeText(r.accessibleName(node)).toLowerCase() ===
              label.toLowerCase()
        );
      if (named) return true;
    }
    const text = bodyHintText().toLowerCase();
    return s.filterLabels.some((label) =>
      text.includes(String(label).toLowerCase())
    );
  }

  function hasSearchUi() {
    const r = R();
    const s = Sel();
    if (r.queryAll(s.userLink).some(r.visible)) return true;
    if (r.findBySelectors(s.searchInputCandidates)) return true;
    if (r.findButtonByName(s.searchButtonNames) && hasFilterControl()) return true;
    if (r.queryAll(s.suspendButton).some(r.visible)) return true;
    if (r.queryAll(s.activateButton).some(r.visible)) return true;
    const text = bodyHintText().toLowerCase();
    if (text.includes("type a search value")) return true;
    if (text.includes("employee number") && text.includes("search")) return true;
    return false;
  }

  /**
   * Higher score wins when the service worker picks a frame.
   * Host/title-only scores still allow the prompt to open on PVHMC IG.
   */
  function score() {
    const r = R();
    const s = Sel();
    let n = 0;
    if (r.queryAll(s.userLink).some(r.visible)) n += 100;
    if (r.queryAll(s.suspendButton).some(r.visible)) n += 80;
    if (r.queryAll(s.activateButton).some(r.visible)) n += 80;
    if (r.findBySelectors(s.searchInputCandidates)) n += 70;
    if (r.findButtonByName(s.searchButtonNames)) n += 40;
    if (hasFilterControl()) n += 40;
    if (bodyHintText().toLowerCase().includes("type a search value")) n += 50;
    if (isImprivataHost()) n += 45;
    if (titleLooksLikeImprivata()) n += 25;
    return n;
  }

  function canRunHere() {
    // Prefer real UI; also allow known IG hosts so Ctrl+Alt+L is never silent.
    return hasSearchUi() || isImprivataHost() || titleLooksLikeImprivata();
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

  function getFilterControl() {
    const r = R();
    const s = Sel();
    for (const label of s.filterLabels) {
      const byLabel = r.findByLabel([label]);
      if (byLabel) return byLabel;
      const named = r
        .queryAll(
          "button, [role='button'], [role='combobox'], select, a, span, div"
        )
        .find((node) => {
          if (!r.visible(node)) return false;
          const name = r.normalizeText(r.accessibleName(node));
          return name.toLowerCase() === label.toLowerCase();
        });
      if (named) return named;
    }
    return null;
  }

  async function selectFilter(target) {
    const r = R();
    const control = getFilterControl();
    if (!control) throw new Error("Imprivata search filter dropdown not found.");

    const current = r.normalizeText(
      r.accessibleName(control) || r.readValue(control) || r.labelForControl(control)
    );
    if (current.toLowerCase() === String(target).toLowerCase()) return true;

    const ok = await r.selectNamedOption(control, target);
    if (!ok) throw new Error(`Failed selecting filter: ${target}`);

    await r.sleep(250);
    const after = getFilterControl();
    const afterName = r.normalizeText(
      r.accessibleName(after) || r.readValue(after) || ""
    );
    if (afterName && afterName.toLowerCase() !== String(target).toLowerCase()) {
      // Some widgets keep a generic accessible name; continue if option click succeeded.
      return true;
    }
    return true;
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
      await selectFilter("First name");
      await setSearchValue(criteria.firstName);
      await clickSearch();
      await waitForUserResults();

      await selectFilter("Last name");
      await setSearchValue(criteria.lastName);
      await clickSearch();
      await r.sleep(50);
      return waitForUserResults();
    }

    await selectFilter("Employee Number");
    await setSearchValue(criteria.employeeID);
    await clickSearch();
    await r.sleep(50);
    return waitForUserResults();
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
    hasSearchUi,
    isImprivataHost,
    score,
    locateUser,
    suspendUser,
    activateUser
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
