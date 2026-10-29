/**
 * Lightweight FormFields modal (text / paragraph / dropdown / toggle).
 */
(function (root) {
  const FF = root.PvhSlashFormFields;

  function ensureStyles() {
    if (document.getElementById("pvh-slash-modal-style")) return;
    const style = document.createElement("style");
    style.id = "pvh-slash-modal-style";
    style.textContent = `
      .pvh-slash-overlay {
        position: fixed; inset: 0; z-index: 2147483646;
        background: rgba(15, 23, 42, 0.45);
        display: flex; align-items: center; justify-content: center;
        font-family: "Segoe UI", system-ui, sans-serif;
      }
      .pvh-slash-modal {
        background: #fff; color: #0f172a; width: min(420px, calc(100vw - 32px));
        max-height: min(80vh, 640px); overflow: auto; border-radius: 12px;
        box-shadow: 0 18px 50px rgba(15, 23, 42, 0.28);
        padding: 20px 20px 16px;
      }
      .pvh-slash-modal h2 {
        margin: 0 0 4px; font-size: 16px; font-weight: 650;
      }
      .pvh-slash-modal .sub {
        margin: 0 0 16px; font-size: 12px; color: #64748b;
      }
      .pvh-slash-field { margin-bottom: 12px; }
      .pvh-slash-field label {
        display: block; font-size: 12px; font-weight: 600;
        margin-bottom: 4px; color: #334155;
      }
      .pvh-slash-field input[type="text"],
      .pvh-slash-field textarea,
      .pvh-slash-field select {
        width: 100%; box-sizing: border-box; border: 1px solid #cbd5e1;
        border-radius: 8px; padding: 8px 10px; font-size: 13px;
        background: #f8fafc;
      }
      .pvh-slash-field textarea { min-height: 72px; resize: vertical; }
      .pvh-slash-toggle {
        display: flex; align-items: center; gap: 8px; font-size: 13px;
      }
      .pvh-slash-actions {
        display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px;
      }
      .pvh-slash-actions button {
        border: 0; border-radius: 8px; padding: 8px 14px; font-size: 13px;
        cursor: pointer; font-weight: 600;
      }
      .pvh-slash-cancel { background: #e2e8f0; color: #334155; }
      .pvh-slash-insert { background: #0f766e; color: #fff; }
    `;
    document.documentElement.appendChild(style);
  }

  /**
   * @param {{ name: string, fields: Array }} opts
   * @returns {Promise<Record<string, string|boolean>|null>}
   */
  function promptFormFields({ name, fields }) {
    ensureStyles();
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

  root.PvhSlashFormModal = { promptFormFields, hasEngine: !!FF };
})(typeof globalThis !== "undefined" ? globalThis : self);
