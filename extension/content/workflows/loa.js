/**
 * Remedyforce LOA ticket workflows (validate / process).
 * Ported from LOAHotkeys.ahk — Chrome DOM only.
 */
(function (root) {
  const R = () => root.PvhWorkflowRunner;
  const Ui = () => root.PvhWorkflowUi;
  const Sel = () => root.PvhWorkflowSelectors.loa;

  let running = false;

  function findField(ids, labels) {
    const r = R();
    return r.findByIds(ids) || r.findByLabel(labels);
  }

  function getDescriptionField() {
    const s = Sel();
    return findField(s.descriptionIds, s.descriptionLabels);
  }

  function getShortDescriptionField() {
    const s = Sel();
    return findField(s.shortDescriptionIds, s.shortDescriptionLabels);
  }

  function getBestContactField() {
    const s = Sel();
    return findField(s.bestContactIds, s.bestContactLabels);
  }

  function getRequestDefinitionField() {
    const s = Sel();
    return findField(s.requestDefinitionIds, s.requestDefinitionLabels);
  }

  function getStatusField() {
    const s = Sel();
    const r = R();
    return r.findById(s.statusId) || r.findByLabel(["Status"]);
  }

  function getUrgencyField() {
    const s = Sel();
    const r = R();
    return r.findById(s.urgencyId) || r.findByLabel(["Urgency"]);
  }

  function canRunHere() {
    return !!(getDescriptionField() && getShortDescriptionField());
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

    let actionType;
    if (
      /DE-ACTIVATE/i.test(descriptionText) ||
      /INACTIVATE/i.test(descriptionText) ||
      /SUSPEND/i.test(descriptionText)
    ) {
      actionType = "DISABLE";
    } else if (/ACTIVATE/i.test(descriptionText)) {
      actionType = "ACTIVATE";
    } else {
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

    const upper = String(shortDescText).toUpperCase();
    let shortAction = "";
    if (
      upper.includes("INACTIVATE") ||
      upper.includes("DE-ACTIVATE") ||
      upper.includes("SUSPEND")
    ) {
      shortAction = "DISABLE";
    } else if (upper.includes("ACTIVATE")) {
      shortAction = "ACTIVATE";
    }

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

  async function setAcknowledgedIfNeeded() {
    const r = R();
    const s = Sel();
    const field = getStatusField();
    if (!field) throw new Error("Status field not found.");

    const current = r.readValue(field).toUpperCase();
    if (current === s.statusValue) return;

    if (field.tagName === "SELECT") {
      if (!r.setNativeValue(field, s.statusValue)) {
        throw new Error("Could not set Status to ACKNOWLEDGED.");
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
      r.setNativeValue(typed, s.statusValue);
    }
    await r.sleep(200);
    typed?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        bubbles: true,
        cancelable: true
      })
    );
    // Prefer clicking a matching option if present.
    const opt = r
      .queryAll('[role="option"], li, .slds-listbox__option, option')
      .find(
        (el) =>
          r.visible(el) &&
          r.normalizeText(el.textContent).toUpperCase() === s.statusValue
      );
    if (opt) r.click(opt);
    await r.sleep(300);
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
      const byText = r
        .queryAll("a, li, [role='option'], tr, div")
        .find(
          (el) =>
            r.visible(el) &&
            r.normalizeText(el.textContent).toLowerCase() === "generic"
        );
      return byText || null;
    }, 10000);

    r.click(lookup);
    await r.sleep(400);

    const ok = r.findButtonByName(["OK", "Ok", "Confirm"]);
    if (ok) r.click(ok);
  }

  async function setUrgencyLow() {
    const r = R();
    const s = Sel();
    const field = getUrgencyField();
    if (!field) throw new Error("Urgency field not found.");

    const current = r.readValue(field).toUpperCase();
    if (current === s.urgencyValue) return;

    if (field.tagName === "SELECT") {
      if (!r.setNativeValue(field, s.urgencyValue)) {
        throw new Error("Could not set Urgency to LOW.");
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
      r.setNativeValue(typed, s.urgencyValue);
    }
    await r.sleep(200);
    const opt = r
      .queryAll('[role="option"], li, .slds-listbox__option, option')
      .find(
        (el) =>
          r.visible(el) &&
          r.normalizeText(el.textContent).toUpperCase() === s.urgencyValue
      );
    if (opt) r.click(opt);
    else {
      typed?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          bubbles: true,
          cancelable: true
        })
      );
    }
    await r.sleep(300);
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
    parseLOADescription,
    validateShortDescription,
    processLOATicket,
    validateOnly: () => processLOATicket(true),
    process: () => processLOATicket(false)
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
