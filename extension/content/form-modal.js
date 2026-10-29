/**
 * Form-field prompt modal (text / paragraph / dropdown / toggle).
 */
(function (root) {
  /**
   * @param {{ name: string, fields: Array }} opts
   * @returns {Promise<Record<string, string|boolean>|null>}
   */
  function promptFormFields({ name, fields }) {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "pvh-slash-overlay";
      overlay.setAttribute("data-pvh-slash", "modal");

      const modal = document.createElement("div");
      modal.className = "pvh-slash-modal";
      modal.innerHTML = `<h2>${escape(name || "Fill fields")}</h2>
        <p class="sub">Complete the fields, then insert into the ticket.</p>
        <form class="pvh-slash-form"></form>
        <div class="pvh-slash-actions">
          <button type="button" class="pvh-slash-cancel">Cancel</button>
          <button type="button" class="pvh-slash-insert">Insert</button>
        </div>`;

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

      function close(result) {
        overlay.remove();
        resolve(result);
      }

      modal.querySelector(".pvh-slash-cancel").addEventListener("click", () =>
        close(null)
      );
      modal.querySelector(".pvh-slash-insert").addEventListener("click", () => {
        const values = {};
        fields.forEach((field) => {
          const el = form.elements.namedItem(field.fieldName);
          if (!el) return;
          if (field.fieldType === "toggle") values[field.fieldName] = !!el.checked;
          else values[field.fieldName] = el.value;
        });
        close(values);
      });

      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) close(null);
      });

      overlay.appendChild(modal);
      document.documentElement.appendChild(overlay);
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
