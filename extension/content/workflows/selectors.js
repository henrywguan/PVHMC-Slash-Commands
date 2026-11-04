/**
 * DOM selectors for Imprivata IG + Remedyforce LOA workflows.
 * Visualforce j_id* ids are fragile — update here when layouts change.
 */
(function (root) {
  const SELECTORS = {
    imprivata: {
      /** Hostnames that always count as Imprivata IG (PVHMC + generic). */
      hostPatterns: [
        "pvhvpwidgapp",
        "pvhvpwidg",
        "imprivata",
        "identitygovernance",
        "identity-governance"
      ],
      userLink: ".user-link, a.user-link, [class*='user-link']",
      suspendButton:
        '[id*="userListItemSuspendButton"], [data-testid*="Suspend"], button[aria-label*="Suspend" i]',
      activateButton:
        '[id*="userListItemActivateButton"], [data-testid*="Activate"], button[aria-label*="Activate" i]',
      searchInputCandidates: [
        'input[placeholder*="search value" i]',
        'input[aria-label*="search value" i]',
        'input[placeholder*="Type a search" i]',
        'input[aria-label*="Type a search" i]',
        'input[placeholder*="search" i]',
        'input[aria-label*="search" i]',
        'input[name*="search" i]',
        'textarea[placeholder*="search value" i]',
        'textarea[aria-label*="search" i]',
        '[role="textbox"][aria-label*="search" i]',
        ".search-input input",
        "input.form-control",
        "input[type='search']"
      ],
      searchButtonNames: ["Search", "SEARCH", "Go"],
      filterLabels: [
        "First name",
        "Last name",
        "Username",
        "Employee Number",
        "Employee ID"
      ],
      okButtonNames: ["OK", "Ok", "Confirm", "Yes"]
    },
    loa: {
      descriptionIds: [
        "thpage:theForm:thePAgeBlock:j_id89:1:pageSectionId:j_id91:10:pageSectionItemId:inputField"
      ],
      shortDescriptionIds: [
        "thpage:theForm:thePAgeBlock:j_id89:1:pageSectionId:j_id91:6:pageSectionItemId:inputField"
      ],
      bestContactIds: [
        "thpage:theForm:thePAgeBlock:j_id89:0:pageSectionId:j_id91:1:pageSectionItemId:inputField"
      ],
      requestDefinitionIds: [
        "thpage:theForm:thePAgeBlock:j_id89:1:pageSectionId:j_id91:4:pageSectionItemId:inputField"
      ],
      /** Survive j_id renumbering when the relative section index stays put. */
      descriptionIdSuffixes: [":10:pageSectionItemId:inputField"],
      shortDescriptionIdSuffixes: [":6:pageSectionItemId:inputField"],
      bestContactIdSuffixes: [":1:pageSectionItemId:inputField"],
      requestDefinitionIdSuffixes: [":4:pageSectionItemId:inputField"],
      statusId: "statusSelectId",
      urgencyId: "urgencySelectId",
      genericLookupId: "a3H4x000001Qy4hEAC",
      descriptionLabels: ["Description"],
      shortDescriptionLabels: ["Short Description", "Subject"],
      bestContactLabels: ["Best Contact", "Best Contact Number"],
      requestDefinitionLabels: ["Request Definition", "Category"],
      bestContactValue: "9405",
      statusValue: "ACKNOWLEDGED",
      urgencyValue: "LOW",
      requestDefinitionText: "Generic"
    }
  };

  root.PvhWorkflowSelectors = SELECTORS;
})(typeof globalThis !== "undefined" ? globalThis : self);
