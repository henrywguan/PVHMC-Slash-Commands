/**
 * DOM selectors for Imprivata IG + Remedyforce LOA workflows.
 * Visualforce j_id* ids are fragile — update here when layouts change.
 */
(function (root) {
  const SELECTORS = {
    imprivata: {
      userLink: ".user-link",
      suspendButton: '[id*="userListItemSuspendButton"]',
      activateButton: '[id*="userListItemActivateButton"]',
      searchInputCandidates: [
        'input[placeholder*="search value" i]',
        'input[aria-label*="search value" i]',
        'input[name*="search" i]',
        'textarea[placeholder*="search value" i]'
      ],
      searchButtonNames: ["Search"],
      filterLabels: ["First name", "Last name", "Username", "Employee Number"],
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
