/**
 * TextZen-like form fields.
 *
 * Authoring syntax (options editor):
 *   {{text:Field Name}}
 *   {{paragraph:Field Name}}
 *   {{dropdown:Field Name|Opt A,Opt B,Opt C}}
 *   {{toggle:Field Name}} ... {{/toggle:Field Name}}
 *
 * Compiled HTML uses TextZen-compatible blot attributes:
 *   <span class="custom-command" data-id="..." data-type="textFieldCommand"
 *         data-config='{"fieldName":"..."}'></span>
 */

(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PvhSlashFormFields = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function () {
  const FIELD_TYPES = {
    text: "textFieldCommand",
    paragraph: "paragraphFieldCommand",
    dropdown: "dropdownFieldCommand",
    toggle: "toggleFieldCommand"
  };

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function blot(type, config) {
    const id = uuid();
    const cfg = escapeHtml(JSON.stringify(config));
    return `<span class="custom-command" data-id="${id}" data-type="${type}" data-config="${cfg}"></span>`;
  }

  /**
   * Compile authoring syntax → HTML with custom-command blots.
   * Plain newlines become <br> for contenteditable / rich paste targets.
   */
  function compileBody(body) {
    let html = String(body || "");

    html = html.replace(
      /\{\{toggle:([^}]+)\}\}([\s\S]*?)\{\{\/toggle:\1\}\}/g,
      (_m, name, inner) => {
        const fieldName = name.trim();
        const start = blot(FIELD_TYPES.toggle, {
          fieldName,
          markerType: "start",
          defaultEnabled: true
        });
        const end = blot(FIELD_TYPES.toggle, {
          fieldName,
          markerType: "end"
        });
        return `${start}${compileBody(inner)}${end}`;
      }
    );

    html = html.replace(/\{\{text:([^}]+)\}\}/g, (_m, name) =>
      blot(FIELD_TYPES.text, { fieldName: name.trim(), defaultValue: "" })
    );

    html = html.replace(/\{\{paragraph:([^}]+)\}\}/g, (_m, name) =>
      blot(FIELD_TYPES.paragraph, { fieldName: name.trim(), defaultValue: "" })
    );

    html = html.replace(/\{\{dropdown:([^}|]+)\|([^}]+)\}\}/g, (_m, name, opts) => {
      const options = opts.split(",").map((o) => {
        const label = o.trim();
        return { name: label, content: label };
      });
      return blot(FIELD_TYPES.dropdown, {
        fieldName: name.trim(),
        options,
        multiselect: false,
        delimiter: ", "
      });
    });

    // Preserve line breaks for plain insertion targets.
    html = html.replace(/\n/g, "<br>");
    return html;
  }

  /**
   * Extract unique form fields from compiled HTML (document order).
   */
  function extractFields(compiledHtml) {
    const doc = new DOMParser().parseFromString(
      `<div id="root">${compiledHtml}</div>`,
      "text/html"
    );
    const root = doc.getElementById("root");
    const fields = [];
    const seen = new Set();
    const toggleMeta = [];

    root.querySelectorAll("span.custom-command").forEach((el) => {
      const type = el.getAttribute("data-type");
      let config = {};
      try {
        config = JSON.parse(el.getAttribute("data-config") || "{}");
      } catch {
        config = {};
      }
      const fieldName = config.fieldName;
      if (!fieldName) return;

      if (type === FIELD_TYPES.toggle) {
        if (config.markerType === "start") {
          toggleMeta.push({
            fieldName,
            defaultEnabled: config.defaultEnabled !== false,
            startEl: el
          });
        }
        if (!seen.has(`toggle:${fieldName}`)) {
          seen.add(`toggle:${fieldName}`);
          fields.push({
            fieldName,
            fieldType: "toggle",
            defaultEnabled: config.defaultEnabled !== false
          });
        }
        return;
      }

      if (seen.has(fieldName)) return;
      seen.add(fieldName);

      if (type === FIELD_TYPES.text) {
        fields.push({
          fieldName,
          fieldType: "text",
          defaultValue: config.defaultValue || ""
        });
      } else if (type === FIELD_TYPES.paragraph) {
        fields.push({
          fieldName,
          fieldType: "paragraph",
          defaultValue: config.defaultValue || ""
        });
      } else if (type === FIELD_TYPES.dropdown) {
        fields.push({
          fieldName,
          fieldType: "dropdown",
          options: config.options || [],
          multiselect: !!config.multiselect,
          delimiter: config.delimiter || ", "
        });
      }
    });

    return { fields, toggleMeta, root };
  }

  /**
   * Apply collected values; strip toggle regions that are off; replace blots with text.
   */
  function applyValues(compiledHtml, values) {
    const { root } = extractFields(compiledHtml);
    const commands = [...root.querySelectorAll("span.custom-command")];

    // Remove disabled toggle ranges (start..end inclusive of markers).
    const stack = [];
    for (const el of commands) {
      const type = el.getAttribute("data-type");
      if (type !== FIELD_TYPES.toggle) continue;
      let config = {};
      try {
        config = JSON.parse(el.getAttribute("data-config") || "{}");
      } catch {
        /* ignore */
      }
      if (config.markerType === "start") {
        stack.push({ fieldName: config.fieldName, el });
      } else if (config.markerType === "end") {
        const start = stack.findLast
          ? stack.findLast((s) => s.fieldName === config.fieldName)
          : [...stack].reverse().find((s) => s.fieldName === config.fieldName);
        if (!start) continue;
        stack.splice(stack.indexOf(start), 1);
        const enabled = values[config.fieldName] !== false && values[config.fieldName] !== "false";
        if (enabled) {
          start.el.remove();
          el.remove();
        } else {
          let node = start.el;
          const end = el;
          while (node) {
            const next = node.nextSibling;
            const isEnd = node === end;
            node.remove();
            if (isEnd) break;
            node = next;
          }
        }
      }
    }

    root.querySelectorAll("span.custom-command").forEach((el) => {
      const type = el.getAttribute("data-type");
      let config = {};
      try {
        config = JSON.parse(el.getAttribute("data-config") || "{}");
      } catch {
        /* ignore */
      }
      if (type === FIELD_TYPES.toggle) {
        el.remove();
        return;
      }
      const raw = values[config.fieldName];
      const text =
        raw === undefined || raw === null
          ? config.defaultValue || ""
          : String(raw);
      el.replaceWith(root.ownerDocument.createTextNode(text));
    });

    // Prefer plain text for Salesforce classic inputs; keep <br> as newlines.
    return root.innerHTML.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
  }

  function hasFormFields(compiledHtml) {
    return /data-type="(text|paragraph|dropdown|toggle)FieldCommand"/.test(
      compiledHtml
    );
  }

  return {
    FIELD_TYPES,
    compileBody,
    extractFields,
    applyValues,
    hasFormFields
  };
});
