/**
 * Form-field prompt modal (text / paragraph / dropdown / toggle).
 * Enter stays inside the modal — never refresh the host page.
 * Dismiss only via the header ✕ or Cancel (no backdrop / Escape wipe).
 */
(function (root) {
  /**
   * @param {{ name: string, fields: Array, subtitle?: string, submitLabel?: string, cancelLabel?: string }} opts
   * @returns {Promise<Record<string, string|boolean>|null>}
   */
  function promptFormFields({
    name,
    fields,
    subtitle = "Complete the fields, then insert into the ticket.",
    submitLabel = "Insert",
    cancelLabel = "Cancel"
  }) {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "pvh-slash-overlay";
      overlay.setAttribute("data-pvh-slash", "modal");

      const modal = document.createElement("div");
      modal.className = "pvh-slash-modal";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.innerHTML = `<div class="pvh-slash-modal-head">
          <h2 id="pvh-slash-modal-title">${escape(name || "Fill fields")}</h2>
          <button type="button" class="pvh-slash-close" aria-label="Close">&times;</button>
        </div>
        <p class="sub">${escape(subtitle)}</p>
        <form class="pvh-slash-form"></form>
        <div class="pvh-slash-actions">
          <button type="button" class="pvh-slash-cancel">${escape(
            cancelLabel
          )}</button>
          <button type="button" class="pvh-slash-insert">${escape(
            submitLabel
          )}</button>
        </div>`;
      modal.setAttribute("aria-labelledby", "pvh-slash-modal-title");

      const form = modal.querySelector("form");
      fields.forEach((field) => {
        const wrap = document.createElement("div");
        wrap.className = "pvh-slash-field";
        if (field.fieldType === "toggle") {
          wrap.innerHTML = `<label class="pvh-slash-toggle">
            <input type="checkbox" name="${escape(field.fieldName)}" ${
            field.defaultEnabled !== false ? "checked" : ""
          } />
            <span>${escape(field.fieldName)}</span>
          </label>`;
        } else if (field.fieldType === "paragraph") {
          wrap.innerHTML = `<label>${escape(field.fieldName)}</label>
            <textarea name="${escape(field.fieldName)}">${escape(
            field.defaultValue || ""
          )}</textarea>`;
        } else if (field.fieldType === "dropdown") {
          const opts = (field.options || [])
            .map(
              (o) =>
                `<option value="${escape(o.content ?? o.name)}">${escape(
                  o.name
                )}</option>`
            )
            .join("");
          wrap.innerHTML = `<label>${escape(field.fieldName)}</label>
            <select name="${escape(field.fieldName)}">${opts}</select>`;
        } else {
          wrap.innerHTML = `<label>${escape(field.fieldName)}</label>
            <input type="text" name="${escape(field.fieldName)}" value="${escape(
            field.defaultValue || ""
          )}" />`;
        }
        form.appendChild(wrap);
      });

      function collectValues() {
        const values = {};
        fields.forEach((field) => {
          const el = form.elements.namedItem(field.fieldName);
          if (!el) return;
          if (field.fieldType === "toggle") values[field.fieldName] = !!el.checked;
          else values[field.fieldName] = el.value;
        });
        return values;
      }

      function close(result) {
        document.removeEventListener("keydown", onDocKey, true);
        overlay.remove();
        resolve(result);
      }

      function submitInsert() {
        close(collectValues());
      }

      /**
       * Capture-phase on document so Enter never bubbles to Remedyforce /
       * Salesforce forms. Textareas keep newlines. Escape is swallowed so the
       * host page does not react, but does not discard in-progress fields —
       * only ✕ / Cancel dismiss.
       */
      function onDocKey(e) {
        // Only intercept keys aimed at the modal — never steal host-page Enter.
        if (!overlay.isConnected || !overlay.contains(e.target)) return;
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        if (e.key !== "Enter") return;
        const tag = (e.target?.tagName || "").toLowerCase();
        if (tag === "textarea") {
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.shiftKey) submitInsert();
      }

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        e.stopPropagation();
        submitInsert();
      });

      modal.querySelector(".pvh-slash-close").addEventListener("click", () =>
        close(null)
      );
      modal.querySelector(".pvh-slash-cancel").addEventListener("click", () =>
        close(null)
      );
      modal.querySelector(".pvh-slash-insert").addEventListener("click", () =>
        submitInsert()
      );

      // Backdrop clicks must not dismiss — preserve in-progress field values.
      overlay.addEventListener("mousedown", (e) => {
        if (e.target === overlay) {
          e.preventDefault();
          e.stopPropagation();
        }
      });

      overlay.appendChild(modal);
      document.documentElement.appendChild(overlay);
      document.addEventListener("keydown", onDocKey, true);
      const first = form.querySelector("input, textarea, select");
      if (first) first.focus();
    });
  }

  function escape(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  root.PvhSlashFormModal = { promptFormFields };
})(typeof globalThis !== "undefined" ? globalThis : self);
