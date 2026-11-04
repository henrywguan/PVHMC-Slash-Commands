/**
 * Remedyforce LOA ticket workflows (validate / process).
 * Ported from LOAHotkeys.ahk — Chrome DOM only.
 */
(function (root) {
  const R = () => root.PvhWorkflowRunner;
  const Ui = () => root.PvhWorkflowUi;
  const Sel = () => root.PvhWorkflowSelectors.loa;

  let running = false;

  function findBySuffixes(suffixes) {
    const r = R();
    for (const suffix of suffixes || []) {
      const el = r.findByIdSuffix?.(suffix);
      if (el) return el;
    }
    return null;
  }

  function findField(ids, labels, suffixes, opts = {}) {
    const r = R();
    return (
      r.findByIds(ids) ||
      findBySuffixes(suffixes) ||
      r.findByLabel(labels) ||
      r.findByLabelDeep?.(labels, document, opts) ||
      null
    );
  }

  /** Description often stores Emp# / Associate / date — use as last-resort locator. */
  function findDescriptionByContent() {
    const r = R();
    const nodes = r.queryAll(
      "textarea, input[type='text'], [contenteditable='true']"
    );
    let best = null;
    let bestLen = 0;
    for (const el of nodes) {
      const v = r.readValue(el);
      if (!v || v.length < 20) continue;
      if (!/Emp#\s*\d+/i.test(v)) continue;
      if (!/Associate/i.test(v)) continue;
      if (!/\d{2}\/\d{2}\/\d{4}/.test(v)) continue;
      if (v.length > bestLen) {
        best = el;
        bestLen = v.length;
      }
    }
    return best;
  }

  function findShortDescriptionByContent(descriptionEl) {
    const r = R();
    const nodes = r.queryAll(
      "textarea, input[type='text'], [contenteditable='true']"
    );
    for (const el of nodes) {
      if (el === descriptionEl) continue;
      const v = r.readValue(el);
      if (!v || v.length > 240) continue;
      if (!/Emp#\d+/i.test(v)) continue;
      if (!detectLoaAction(v)) continue;
      return el;
    }
    return null;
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
        { preferTextarea: true }
      ) || findShortDescriptionByContent(desc)
    );
  }

  function getBestContactField() {
    const s = Sel();
    return findField(
      s.bestContactIds,
      s.bestContactLabels,
      s.bestContactIdSuffixes
    );
  }

  function getRequestDefinitionField() {
    const s = Sel();
    return findField(
      s.requestDefinitionIds,
      s.requestDefinitionLabels,
      s.requestDefinitionIdSuffixes
    );
  }

  function getStatusField() {
    const s = Sel();
    const r = R();
    return (
      r.findById(s.statusId) ||
      r.findByLabel(["Status"]) ||
      r.findByLabelDeep?.(["Status"])
    );
  }

  function getUrgencyField() {
    const s = Sel();
    const r = R();
    return (
      r.findById(s.urgencyId) ||
      r.findByLabel(["Urgency"]) ||
      r.findByLabelDeep?.(["Urgency"])
    );
  }

  function canRunHere() {
    return !!(getDescriptionField() && getShortDescriptionField());
  }

  /** Frame score for SW picking — stronger when both LOA fields resolve. */
  function score() {
    const desc = getDescriptionField();
    const short = getShortDescriptionField();
    if (desc && short) return 90;
    let n = 0;
    if (desc || short) n += 25;
    const href = String(location.href || "").toLowerCase();
    if (/salesforce|force\.com|remedyforce|visual\.force|pvhmc/.test(href)) {
      n += 10;
    }
    try {
      const sample = String(document.body?.innerText || "").slice(0, 5000);
      if (/Emp#\s*\d+/i.test(sample) && /Associate/i.test(sample)) n += 20;
      if (/short description|request definition|best contact/i.test(sample)) {
        n += 10;
      }
    } catch {
      /* ignore */
    }
    return n;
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
    const dateMatch = String(descriptionText).match(/(\d{2}\/\d{2}\/\d{4})/);
    if (!dateMatch) throw new Error("Date not found in Description.");
    const fullDate = dateMatch[1];
    const monthDayMatch = fullDate.match(/^(\d{2}\/\d{2})\/\d{4}$/);
    if (!monthDayMatch) throw new Error("Unable to parse Month/Day.");
    const monthDay = monthDayMatch[1];

    const empMatch = String(descriptionText).match(/Emp#\s*(\d+)/i);
    if (!empMatch) throw new Error("Employee Number not found.");
    const employeeNumber = empMatch[1];

    const nameMatch = String(descriptionText).match(
      /Associate\s+(.*?)\s*,\s*Emp#/i
    );
    if (!nameMatch) throw new Error("Associate Name not found.");
    const associateName = nameMatch[1].trim();

    const actionType = detectLoaAction(descriptionText);
    if (!actionType) {
      throw new Error("Unable to determine ACTIVATE or DISABLE action.");
    }

    return {
      AssociateName: associateName,
      EmployeeNumber: employeeNumber,
      FullDate: fullDate,
      MonthDay: monthDay,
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
      const descriptionText = r.readValue(descriptionField);
      const shortDescText = r.readValue(shortDescField);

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
