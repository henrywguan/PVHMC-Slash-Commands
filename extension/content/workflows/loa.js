/**
 * Remedyforce LOA ticket workflows (validate / process).
 * Ported from LOAHotkeys.ahk — Chrome DOM only.
 */
(function (root) {
  const R = () => root.PvhWorkflowRunner;
  const Ui = () => root.PvhWorkflowUi;
  const Sel = () => root.PvhWorkflowSelectors.loa;

  let running = false;

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  /** True when text looks like an LOA description body. */
  function looksLikeLoaDescription(text) {
    const v = String(text || "");
    if (v.length < 16) return false;
    if (!/Emp#\s*\d+/i.test(v)) return false;
    if (!/Associate/i.test(v)) return false;
    return !!(extractLoaDate(v) || /\d{1,2}\s*[\/\-.]\s*\d{1,2}/.test(v));
  }

  /**
   * Accept common ticket date forms (zero-padded or not, / - . separators).
   * Returns { fullDate: "MM/DD/YYYY", monthDay: "MM/DD" } or null.
   */
  function extractLoaDate(text) {
    const raw = String(text || "");
    const patterns = [
      // Prefer dates near LOA keywords.
      /(?:as of|effective|date|on)\s*[:=]?\s*(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})/i,
      /(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4})/,
      /(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2})(?!\d)/
    ];
    for (const re of patterns) {
      const m = raw.match(re);
      if (!m) continue;
      let month = Number(m[1]);
      let day = Number(m[2]);
      let year = Number(m[3]);
      if (year < 100) year += 2000;
      if (month < 1 || month > 12 || day < 1 || day > 31) continue;
      if (year < 2000 || year > 2100) continue;
      return {
        fullDate: `${pad2(month)}/${pad2(day)}/${year}`,
        monthDay: `${pad2(month)}/${pad2(day)}`
      };
    }
    return null;
  }

  function workspaceRoot(el) {
    let n = el;
    while (n && n.nodeType === 1) {
      const role = (n.getAttribute?.("role") || "").toLowerCase();
      if (role === "tabpanel") return n;
      const cls = String(n.className || "");
      if (/tabContent|oneWorkspace|workspaceTab|navexWorkspace/i.test(cls)) {
        return n;
      }
      n = n.parentElement;
    }
    return el?.ownerDocument || document;
  }

  function sameWorkspace(a, b) {
    if (!a || !b) return false;
    return workspaceRoot(a) === workspaceRoot(b);
  }

  function pickBestCandidate(candidates, nearEl = null) {
    const r = R();
    let list = (candidates || []).filter(Boolean);
    if (!list.length) return null;
    if (nearEl) {
      const same = list.filter((el) => sameWorkspace(nearEl, el));
      if (same.length) list = same;
    }
    if (list.length === 1) return list[0];
    list.sort(
      (a, b) =>
        (r.workspaceAffinity?.(b) || 0) - (r.workspaceAffinity?.(a) || 0)
    );
    return list[0];
  }

  function collectFieldCandidates(ids, labels, suffixes, opts = {}) {
    const r = R();
    /** @type {Element[]} */
    const out = [];
    const add = (el) => {
      if (el && out.indexOf(el) === -1) out.push(el);
    };

    for (const id of ids || []) add(r.findById(id));
    for (const suffix of suffixes || []) {
      const all = r.findAllByIdSuffix?.(suffix) || [];
      if (all.length) all.forEach(add);
      else add(r.findByIdSuffix?.(suffix));
    }
    add(r.findByLabel(labels));
    add(r.findByLabelDeep?.(labels, document, opts));
    return out;
  }

  function findField(ids, labels, suffixes, opts = {}, nearEl = null) {
    return pickBestCandidate(
      collectFieldCandidates(ids, labels, suffixes, opts),
      nearEl
    );
  }

  /** Description often stores Emp# / Associate / date — use as last-resort locator. */
  function findDescriptionByContent() {
    const r = R();
    const nodes = r.queryAll(
      "textarea, input[type='text'], [contenteditable='true']"
    );
    /** @type {Element[]} */
    const hits = [];
    for (const el of nodes) {
      const v = r.plainText?.(el) || r.readValue(el);
      if (!looksLikeLoaDescription(v)) continue;
      hits.push(el);
    }
    return pickBestCandidate(hits);
  }

  function findShortDescriptionByContent(descriptionEl) {
    const r = R();
    const nodes = r.queryAll(
      "textarea, input[type='text'], [contenteditable='true']"
    );
    /** @type {Element[]} */
    const hits = [];
    for (const el of nodes) {
      if (el === descriptionEl) continue;
      const v = r.plainText?.(el) || r.readValue(el);
      if (!v || v.length > 280) continue;
      if (!/Emp#\s*\d+/i.test(v)) continue;
      if (!detectLoaAction(v)) continue;
      hits.push(el);
    }
    return pickBestCandidate(hits);
  }

  function getDescriptionField() {
    const s = Sel();
    return (
      findField(s.descriptionIds, s.descriptionLabels, s.descriptionIdSuffixes, {
        preferTextarea: true
      }) || findDescriptionByContent()
    );
  }

  function getShortDescriptionField() {
    const s = Sel();
    const desc = getDescriptionField();
    return (
      findField(
        s.shortDescriptionIds,
        s.shortDescriptionLabels,
        s.shortDescriptionIdSuffixes,
        { preferTextarea: true },
        desc
      ) || findShortDescriptionByContent(desc)
    );
  }

  function getBestContactField() {
    const s = Sel();
    const desc = getDescriptionField();
    return findField(
      s.bestContactIds,
      s.bestContactLabels,
      s.bestContactIdSuffixes,
      {},
      desc
    );
  }

  function getRequestDefinitionField() {
    const s = Sel();
    const desc = getDescriptionField();
    return findField(
      s.requestDefinitionIds,
      s.requestDefinitionLabels,
      s.requestDefinitionIdSuffixes,
      {},
      desc
    );
  }

  function getStatusField() {
    const s = Sel();
    const r = R();
    return pickBestCandidate([
      r.findById(s.statusId),
      r.findByLabel(["Status"]),
      r.findByLabelDeep?.(["Status"])
    ]);
  }

  function getUrgencyField() {
    const s = Sel();
    const r = R();
    return pickBestCandidate([
      r.findById(s.urgencyId),
      r.findByLabel(["Urgency"]),
      r.findByLabelDeep?.(["Urgency"])
    ]);
  }

  function canRunHere() {
    return !!(getDescriptionField() && getShortDescriptionField());
  }

  /** Frame score for SW picking — prefer the active ticket tab’s fields. */
  function score() {
    const r = R();
    const desc = getDescriptionField();
    const short = getShortDescriptionField();
    let n = 0;
    if (desc && short) n = 100;
    else if (desc || short) n = 30;
    else {
      const href = String(location.href || "").toLowerCase();
      if (/salesforce|force\.com|remedyforce|visual\.force|pvhmc/.test(href)) {
        n += 10;
      }
      try {
        const sample = String(document.body?.innerText || "").slice(0, 5000);
        if (/Emp#\s*\d+/i.test(sample) && /Associate/i.test(sample)) n += 20;
      } catch {
        /* ignore */
      }
      return n;
    }

    const affinity =
      (r.workspaceAffinity?.(desc) || 0) +
      Math.floor((r.workspaceAffinity?.(short) || 0) / 2);
    return n + affinity;
  }

  function detectLoaAction(text) {
    const raw = String(text || "");
    if (/DE-ACTIVATE/i.test(raw) || /INACTIVATE/i.test(raw) || /SUSPEND/i.test(raw)) {
      return "DISABLE";
    }
    if (/ACTIVATE/i.test(raw)) return "ACTIVATE";
    return "";
  }

  function parseLOADescription(descriptionText) {
    const text = R().plainText?.(descriptionText) || String(descriptionText || "");
    const date = extractLoaDate(text);
    if (!date) {
      throw new Error(
        "Date not found in Description. Expected a date like 11/4/2026 or 11/04/2026."
      );
    }

    const empMatch = text.match(/Emp#\s*(\d+)/i);
    if (!empMatch) throw new Error("Employee Number not found.");
    const employeeNumber = empMatch[1];

    const nameMatch = text.match(/Associate\s+(.*?)\s*,\s*Emp#/i);
    if (!nameMatch) throw new Error("Associate Name not found.");
    const associateName = nameMatch[1].trim();

    const actionType = detectLoaAction(text);
    if (!actionType) {
      throw new Error("Unable to determine ACTIVATE or DISABLE action.");
    }

    return {
      AssociateName: associateName,
      EmployeeNumber: employeeNumber,
      FullDate: date.fullDate,
      MonthDay: date.monthDay,
      ActionType: actionType
    };
  }

  function validateShortDescription(shortDescText, expectedAction) {
    if (!/Emp#\d+/i.test(shortDescText)) {
      throw new Error("Short Description missing Employee Number.");
    }
    const shortAction = detectLoaAction(shortDescText);
    if (!shortAction) {
      throw new Error("Unable to determine action from Short Description.");
    }
    if (shortAction !== expectedAction) {
      throw new Error(
        "Description and Short Description actions do not match."
      );
    }
  }

  async function setBestContact() {
    const r = R();
    const s = Sel();
    const field = getBestContactField();
    if (!field) throw new Error("Best Contact field not found.");
    if (!r.setNativeValue(field, s.bestContactValue)) {
      throw new Error("Could not set Best Contact.");
    }
  }

  /** Shared Status / Urgency picker path. */
  async function setComboboxValue(field, value, label) {
    const r = R();
    if (!field) throw new Error(`${label} field not found.`);

    const current = r.readValue(field).toUpperCase();
    if (current === String(value).toUpperCase()) return;

    if (field.tagName === "SELECT") {
      if (!r.setNativeValue(field, value)) {
        throw new Error(`Could not set ${label} to ${value}.`);
      }
      return;
    }

    r.click(field);
    await r.sleep(400);
    const typed =
      field.tagName === "INPUT" || field.tagName === "TEXTAREA"
        ? field
        : document.activeElement;
    if (typed && (typed.tagName === "INPUT" || typed.tagName === "TEXTAREA")) {
      r.setNativeValue(typed, value);
    }
    await r.sleep(200);

    const want = String(value).toUpperCase();
    const opt = r
      .queryAll(
        '[role="option"], .slds-listbox__option, .mat-option, md-option, option'
      )
      .find(
        (el) =>
          r.visible(el) && r.normalizeText(el.textContent).toUpperCase() === want
      );
    if (opt) r.click(opt);
    else if (typed) r.fireKey(typed, "Enter", "Enter");
    await r.sleep(300);
  }

  async function setAcknowledgedIfNeeded() {
    const s = Sel();
    await setComboboxValue(getStatusField(), s.statusValue, "Status");
  }

  async function setUrgencyLow() {
    const s = Sel();
    await setComboboxValue(getUrgencyField(), s.urgencyValue, "Urgency");
  }

  async function setRequestDefinitionGeneric() {
    const r = R();
    const s = Sel();
    const field = getRequestDefinitionField();
    if (!field) throw new Error("Request Definition field not found.");

    field.focus();
    await r.sleep(150);
    r.setNativeValue(field, s.requestDefinitionText);
    await r.sleep(200);

    const lookup = await r.waitFor(() => {
      const byId = r.findById(s.genericLookupId);
      if (byId && r.visible(byId)) return byId;
      return (
        r
          .queryAll("a, [role='option'], tr")
          .find(
            (el) =>
              r.visible(el) &&
              r.normalizeText(el.textContent).toLowerCase() === "generic"
          ) || null
      );
    }, 10000);

    r.click(lookup);
    await r.sleep(400);

    const ok = r.findButtonByName(["OK", "Ok", "Confirm"]);
    if (ok) r.click(ok);
  }

  async function processLOATicket(validationOnly) {
    if (!canRunHere()) return { handled: false };
    if (running) {
      Ui().toast("An LOA workflow is already running.", "info");
      return { handled: true };
    }
    running = true;
    const r = R();
    const UiApi = Ui();
    try {
      const descriptionField = getDescriptionField();
      const shortDescField = getShortDescriptionField();
      const descriptionText =
        r.plainText?.(descriptionField) || r.readValue(descriptionField);
      const shortDescText =
        r.plainText?.(shortDescField) || r.readValue(shortDescField);

      const loa = parseLOADescription(descriptionText);
      validateShortDescription(shortDescText, loa.ActionType);

      if (validationOnly) {
        await UiApi.alertModal({
          title: "LOA Validation PASSED",
          message: [
            `Associate: ${loa.AssociateName}`,
            `Employee #: ${loa.EmployeeNumber}`,
            `Date: ${loa.FullDate}`,
            `Action: ${loa.ActionType}`
          ].join("\n")
        });
        return { handled: true, ok: true, loa };
      }

      const newShortDesc = String(shortDescText).replace(
        /^Subject:\s*/i,
        `${loa.MonthDay} - `
      );
      if (!r.setNativeValue(shortDescField, newShortDesc)) {
        throw new Error("Could not update Short Description.");
      }

      await setBestContact();
      await setAcknowledgedIfNeeded();
      await setRequestDefinitionGeneric();
      await setUrgencyLow();

      await UiApi.alertModal({
        title: "LOA processing completed",
        message: [
          "LOA processing completed successfully.",
          "",
          `Associate: ${loa.AssociateName}`,
          `Employee #: ${loa.EmployeeNumber}`,
          `Action: ${loa.ActionType}`
        ].join("\n")
      });
      return { handled: true, ok: true, loa };
    } catch (err) {
      await UiApi.alertModal({
        title: "LOA Processing Failed",
        message: err?.message || String(err)
      });
      return { handled: true, ok: false };
    } finally {
      running = false;
    }
  }

  root.PvhLoaWorkflows = {
    canRunHere,
    score,
    validateOnly: () => processLOATicket(true),
    process: () => processLOATicket(false)
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
