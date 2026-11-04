/**
 * Workflow UI: toast, alert, and pick-list modal (Remedyforce-safe keys).
 */
(function (root) {
  function escape(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ensureToastHost() {
    let host = document.getElementById("pvh-workflow-toast-host");
    if (host) return host;
    host = document.createElement("div");
    host.id = "pvh-workflow-toast-host";
    host.className = "pvh-workflow-toast-host";
    host.setAttribute("data-pvh-slash", "toast-host");
    document.documentElement.appendChild(host);
    return host;
  }

  /**
   * @param {string} message
   * @param {"info"|"success"|"error"} [kind]
   * @param {number} [ms]
   */
  function toast(message, kind = "info", ms = 4200) {
    const host = ensureToastHost();
    const el = document.createElement("div");
    el.className = `pvh-workflow-toast is-${kind}`;
    el.setAttribute("role", "status");
    el.textContent = message;
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add("is-visible"));
    setTimeout(() => {
      el.classList.remove("is-visible");
      setTimeout(() => el.remove(), 220);
    }, ms);
  }

  /**
   * @param {{ title?: string, message: string, okLabel?: string }} opts
   * @returns {Promise<void>}
   */
  function alertModal({ title = "PVHMC Slash", message, okLabel = "OK" }) {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "pvh-slash-overlay";
      overlay.setAttribute("data-pvh-slash", "workflow-alert");

      const modal = document.createElement("div");
      modal.className = "pvh-slash-modal";
      modal.innerHTML = `<h2>${escape(title)}</h2>
        <p class="sub" style="white-space:pre-wrap">${escape(message)}</p>
        <div class="pvh-slash-actions">
          <button type="button" class="pvh-slash-insert">${escape(okLabel)}</button>
        </div>`;

      function close() {
        document.removeEventListener("keydown", onDocKey, true);
        overlay.remove();
        resolve();
      }

      function onDocKey(e) {
        if (!overlay.isConnected || !overlay.contains(e.target)) return;
        if (e.key === "Escape" || e.key === "Enter") {
          e.preventDefault();
          e.stopImmediatePropagation();
          close();
        }
      }

      modal.querySelector(".pvh-slash-insert").addEventListener("click", close);
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) close();
      });

      overlay.appendChild(modal);
      document.documentElement.appendChild(overlay);
      document.addEventListener("keydown", onDocKey, true);
      modal.querySelector(".pvh-slash-insert").focus();
    });
  }

  /**
   * @param {{ title?: string, message?: string, items: string[], confirmLabel?: string }} opts
   * @returns {Promise<number|null>} selected index, or null if cancelled
   */
  function promptPickList({
    title = "Select",
    message = "Choose one:",
    items,
    confirmLabel = "Select"
  }) {
    return new Promise((resolve) => {
      const list = Array.isArray(items) ? items : [];
      const overlay = document.createElement("div");
      overlay.className = "pvh-slash-overlay";
      overlay.setAttribute("data-pvh-slash", "workflow-picker");

      const modal = document.createElement("div");
      modal.className = "pvh-slash-modal";
      modal.innerHTML = `<h2>${escape(title)}</h2>
        <p class="sub">${escape(message)}</p>
        <form class="pvh-slash-form">
          <div class="pvh-slash-field">
            <select name="pick" size="${Math.min(10, Math.max(3, list.length))}" class="pvh-workflow-picklist">
              ${list
                .map(
                  (item, i) =>
                    `<option value="${i}"${i === 0 ? " selected" : ""}>${escape(
                      item
                    )}</option>`
                )
                .join("")}
            </select>
          </div>
        </form>
        <div class="pvh-slash-actions">
          <button type="button" class="pvh-slash-cancel">Cancel</button>
          <button type="button" class="pvh-slash-insert">${escape(
            confirmLabel
          )}</button>
        </div>`;

      const select = modal.querySelector("select");

      function close(result) {
        document.removeEventListener("keydown", onDocKey, true);
        overlay.remove();
        resolve(result);
      }

      function submit() {
        const idx = Number(select.value);
        if (Number.isNaN(idx)) close(null);
        else close(idx);
      }

      function onDocKey(e) {
        if (!overlay.isConnected || !overlay.contains(e.target)) return;
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          close(null);
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopImmediatePropagation();
          submit();
        }
      }

      modal.querySelector(".pvh-slash-cancel").addEventListener("click", () =>
        close(null)
      );
      modal.querySelector(".pvh-slash-insert").addEventListener("click", submit);
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) close(null);
      });

      overlay.appendChild(modal);
      document.documentElement.appendChild(overlay);
      document.addEventListener("keydown", onDocKey, true);
      select.focus();
    });
  }

  root.PvhWorkflowUi = { toast, alertModal, promptPickList };
})(typeof globalThis !== "undefined" ? globalThis : self);
