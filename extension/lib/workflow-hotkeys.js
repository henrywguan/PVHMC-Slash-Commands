/**
 * Workflow command ids + default Chrome shortcuts (Alt+letter).
 * Actual bindings live in chrome.commands / chrome://extensions/shortcuts.
 */
(function (root) {
  /** @type {Array<{id:string,label:string,ctrl:boolean,alt:boolean,shift:boolean,key:string,suggested:string}>} */
  const DEFAULTS = [
    {
      id: "imprivata-locate",
      label: "Imprivata: Locate user",
      ctrl: false,
      alt: true,
      shift: false,
      key: "l",
      suggested: "Alt+L"
    },
    {
      id: "imprivata-suspend",
      label: "Imprivata: Suspend user",
      ctrl: false,
      alt: true,
      shift: false,
      key: "i",
      suggested: "Alt+I"
    },
    {
      id: "imprivata-activate",
      label: "Imprivata: Activate user",
      ctrl: false,
      alt: true,
      shift: false,
      key: "a",
      suggested: "Alt+A"
    },
    {
      id: "loa-process",
      label: "LOA: Process ticket",
      ctrl: false,
      alt: true,
      shift: false,
      key: "t",
      suggested: "Alt+T"
    },
    {
      id: "loa-validate",
      label: "LOA: Validate only",
      ctrl: false,
      alt: true,
      shift: true,
      key: "t",
      suggested: "Alt+Shift+T"
    }
  ];

  function formatBinding(b) {
    const parts = [];
    if (b.ctrl) parts.push("Ctrl");
    if (b.alt) parts.push("Alt");
    if (b.shift) parts.push("Shift");
    parts.push(String(b.key || "?").toUpperCase());
    return parts.join("+");
  }

  function tipFor(workflowId) {
    if (String(workflowId).startsWith("imprivata")) {
      return "Imprivata UI not found. Open Identity Governance (Users search), reload the tab if you just updated the extension, then try again.";
    }
    if (String(workflowId).startsWith("loa")) {
      return "LOA fields not found. Open the Remedyforce LOA ticket (Description + Short Description), then reload this tab if you just updated the extension.";
    }
    return "This workflow is not available on the current page.";
  }

  /** Merge chrome.commands.getAll() shortcuts onto DEFAULTS for Options display. */
  function mergeChromeCommands(commandList) {
    const byName = new Map(
      (commandList || []).map((c) => [c.name, c.shortcut || ""])
    );
    return DEFAULTS.map((row) => {
      const shortcut = byName.get(row.id) || "";
      return {
        ...row,
        shortcut: shortcut || row.suggested,
        assigned: !!shortcut
      };
    });
  }

  root.PvhWorkflowHotkeys = {
    DEFAULTS,
    formatBinding,
    tipFor,
    mergeChromeCommands
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
