/**
 * Form fields + date/time + clipboard commands.
 *
 * Authoring syntax (options Message):
 *   {{text:Field Name}}
 *   {{paragraph:Field Name}}
 *   {{dropdown:Field Name|Opt A,Opt B}}
 *   {{toggle:Field Name}} ... {{/toggle:Field Name}}
 *   {{date:FORMAT}} or {{date:FORMAT|OFFSET}}   e.g. {{date:MM/dd/yyyy}} {{date:DDDD|+1d}}
 *   {{clipboard}}
 *
 * Compiled HTML uses span.custom-command markers
 * (data-id, data-type, data-config).
 */

(function (root) {
  const FIELD_TYPES = {
    text: "textFieldCommand",
    paragraph: "paragraphFieldCommand",
    dropdown: "dropdownFieldCommand",
    toggle: "toggleFieldCommand",
    dateTime: "dateTimeCommand",
    clipboard: "insertClipboardDataCommand"
  };

  /** Date format presets used by the options Message toolbar. */
  const DATE_PRESETS = [
    { label: "Numeric date (MM/dd/yyyy)", value: "MM/dd/yyyy" },
    { label: "Long full date", value: "DDDD" },
    { label: "Short full date", value: "DDD" },
    { label: "Long year", value: "yyyy" },
    { label: "Short year", value: "yy" },
    { label: "Long month", value: "LLLL" },
    { label: "Long day", value: "EEEE" },
    { label: "Month (01-12)", value: "MM" },
    { label: "Day (01-31)", value: "dd" },
    { label: "Month (1-12)", value: "M" },
    { label: "Day (1-31)", value: "d" },
    { label: "24-hour time", value: "HH:mm" },
    { label: "12-hour time", value: "hh:mm a" }
  ];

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

  function parseConfig(el) {
    try {
      return JSON.parse(el.getAttribute("data-config") || "{}");
    } catch {
      return {};
    }
  }

  function fieldMarker(type, config) {
    const id = uuid();
    const cfg = escapeHtml(JSON.stringify(config));
    return `<span class="custom-command" data-id="${id}" data-type="${type}" data-config="${cfg}"></span>`;
  }

  function applyOffset(date, offset) {
    if (!offset || !String(offset).trim()) return date;
    const re = /([+-]?)(\d+)(ms|s|m|h|d|w|M|Q|y)/g;
    let d = new Date(date.getTime());
    let m;
    while ((m = re.exec(offset)) !== null) {
      const sign = m[1] === "-" ? -1 : 1;
      const n = parseInt(m[2], 10) * sign;
      const unit = m[3];
      if (unit === "ms") d = new Date(d.getTime() + n);
      else if (unit === "s") d = new Date(d.getTime() + n * 1000);
      else if (unit === "m") d = new Date(d.getTime() + n * 60 * 1000);
      else if (unit === "h") d = new Date(d.getTime() + n * 60 * 60 * 1000);
      else if (unit === "d") d.setDate(d.getDate() + n);
      else if (unit === "w") d.setDate(d.getDate() + n * 7);
      else if (unit === "M") d.setMonth(d.getMonth() + n);
      else if (unit === "Q") d.setMonth(d.getMonth() + n * 3);
      else if (unit === "y") d.setFullYear(d.getFullYear() + n);
    }
    return d;
  }

  function pad(n, w = 2) {
    return String(n).padStart(w, "0");
  }

  /**
   * Format a Date with the tokens used in DATE_PRESETS.
   * Special cases: DDDD / DDD = long/short full date.
   */
  function formatDateTime(date, format) {
    const d = date instanceof Date ? date : new Date(date);
    const fmt = format || "MM/dd/yyyy";
    if (fmt === "DDDD") {
      return d.toLocaleDateString(undefined, {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
      });
    }
    if (fmt === "DDD") {
      return d.toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric"
      });
    }

    const monthsLong = d.toLocaleDateString(undefined, { month: "long" });
    const weekdaysLong = d.toLocaleDateString(undefined, { weekday: "long" });
    const hours24 = d.getHours();
    const hours12 = hours24 % 12 || 12;
    const ampm = hours24 < 12 ? "AM" : "PM";

    const tokens = [
      ["yyyy", String(d.getFullYear())],
      ["yy", String(d.getFullYear()).slice(-2)],
      ["LLLL", monthsLong],
      ["EEEE", weekdaysLong],
      ["HH", pad(hours24)],
      ["hh", pad(hours12)],
      ["mm", pad(d.getMinutes())],
      ["MM", pad(d.getMonth() + 1)],
      ["dd", pad(d.getDate())],
      ["M", String(d.getMonth() + 1)],
      ["d", String(d.getDate())],
      ["a", ampm]
    ];

    let out = fmt;
    const held = [];
    tokens.forEach(([tok, val], i) => {
      const key = `\u0000${i}\u0000`;
      if (out.includes(tok)) {
        out = out.split(tok).join(key);
        held.push([key, val]);
      }
    });
    held.forEach(([key, val]) => {
      out = out.split(key).join(val);
    });
    return out;
  }

  function resolveDateConfig(config, now = new Date()) {
    const shifted = applyOffset(now, config?.offset || "");
    return formatDateTime(shifted, config?.format || "MM/dd/yyyy");
  }

  function validateOffset(offset) {
    if (!offset || !String(offset).trim()) return { valid: true };
    const cleaned = String(offset)
      .replace(/([+-]?)(\d+)(ms|s|m|h|d|w|M|Q|y)/g, "")
      .replace(/\s+/g, "");
    return cleaned.length
      ? { valid: false, invalidPart: cleaned }
      : { valid: true };
  }

  function compileBody(body) {
    let html = String(body || "");

    html = html.replace(
      /\{\{toggle:([^}]+)\}\}([\s\S]*?)\{\{\/toggle:\1\}\}/g,
      (_m, name, inner) => {
        const fieldName = name.trim();
        const start = fieldMarker(FIELD_TYPES.toggle, {
          fieldName,
          markerType: "start",
          defaultEnabled: true
        });
        const end = fieldMarker(FIELD_TYPES.toggle, {
          fieldName,
          markerType: "end"
        });
        return `${start}${compileBody(inner)}${end}`;
      }
    );

    html = html.replace(/\{\{text:([^}]+)\}\}/g, (_m, name) =>
      fieldMarker(FIELD_TYPES.text, { fieldName: name.trim(), defaultValue: "" })
    );

    html = html.replace(/\{\{paragraph:([^}]+)\}\}/g, (_m, name) =>
      fieldMarker(FIELD_TYPES.paragraph, {
        fieldName: name.trim(),
        defaultValue: ""
      })
    );

    html = html.replace(/\{\{dropdown:([^}|]+)\|([^}]+)\}\}/g, (_m, name, opts) => {
      const options = opts.split(",").map((o) => {
        const label = o.trim();
        return { name: label, content: label };
      });
      return fieldMarker(FIELD_TYPES.dropdown, {
        fieldName: name.trim(),
        options,
        multiselect: false,
        delimiter: ", "
      });
    });

    html = html.replace(/\{\{date:([^}|]+)(?:\|([^}]*))?\}\}/g, (_m, format, offset) =>
      fieldMarker(FIELD_TYPES.dateTime, {
        format: format.trim(),
        offset: (offset || "").trim()
      })
    );

    html = html.replace(/\{\{clipboard\}\}/g, () =>
      fieldMarker(FIELD_TYPES.clipboard, { raw: true })
    );

    html = html.replace(/\n/g, "<br>");
    return html;
  }

  function extractFields(compiledHtml) {
    const doc = new DOMParser().parseFromString(
      `<div id="root">${compiledHtml}</div>`,
      "text/html"
    );
    const root = doc.getElementById("root");
    const fields = [];
    const seen = new Set();

    root.querySelectorAll("span.custom-command").forEach((el) => {
      const type = el.getAttribute("data-type");
      const config = parseConfig(el);
      const fieldName = config.fieldName;
      if (!fieldName) return;

      if (type === FIELD_TYPES.toggle) {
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

    return { fields, root };
  }

  function removeRange(startEl, endEl) {
    let node = startEl;
    while (node) {
      const next = node.nextSibling;
      const isEnd = node === endEl;
      node.remove();
      if (isEnd) break;
      node = next;
    }
  }

  function processToggles(root, values) {
    const commands = [...root.querySelectorAll("span.custom-command")];
    const stack = [];
    for (const el of commands) {
      if (el.getAttribute("data-type") !== FIELD_TYPES.toggle) continue;
      const config = parseConfig(el);
      if (config.markerType === "start") {
        stack.push({ fieldName: config.fieldName, el });
        continue;
      }
      if (config.markerType !== "end") continue;

      const start = stack.findLast
        ? stack.findLast((s) => s.fieldName === config.fieldName)
        : [...stack].reverse().find((s) => s.fieldName === config.fieldName);
      if (!start) continue;
      stack.splice(stack.indexOf(start), 1);

      const enabled =
        values[config.fieldName] !== false && values[config.fieldName] !== "false";
      if (enabled) {
        start.el.remove();
        el.remove();
      } else {
        removeRange(start.el, el);
      }
    }
  }

  function toPlainText(root) {
    return root.innerHTML.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
  }

  /** Sync apply — form fields + date/time. Clipboard markers become empty unless provided. */
  function applyValues(compiledHtml, values, options = {}) {
    const { root } = extractFields(compiledHtml);
    processToggles(root, values || {});
    const now = options.now || new Date();

    root.querySelectorAll("span.custom-command").forEach((el) => {
      const type = el.getAttribute("data-type");
      const config = parseConfig(el);
      if (type === FIELD_TYPES.toggle) {
        el.remove();
        return;
      }
      if (type === FIELD_TYPES.dateTime) {
        el.replaceWith(
          root.ownerDocument.createTextNode(resolveDateConfig(config, now))
        );
        return;
      }
      if (type === FIELD_TYPES.clipboard) {
        const fallback =
          options.clipboardText != null ? String(options.clipboardText) : "";
        el.replaceWith(root.ownerDocument.createTextNode(fallback));
        return;
      }
      const raw = values[config.fieldName];
      const text =
        raw === undefined || raw === null
          ? config.defaultValue || ""
          : String(raw);
      el.replaceWith(root.ownerDocument.createTextNode(text));
    });

    return toPlainText(root);
  }

  async function readClipboardText() {
    try {
      if (navigator.clipboard?.readText) {
        return await navigator.clipboard.readText();
      }
    } catch {
      /* fall through */
    }
    return "";
  }

  /** Async apply — also reads clipboard when a clipboard marker is present. */
  async function applyValuesAsync(compiledHtml, values, options = {}) {
    let clipboardText = options.clipboardText;
    if (clipboardText == null && /insertClipboardDataCommand/.test(compiledHtml)) {
      clipboardText = await readClipboardText();
    }
    return applyValues(compiledHtml, values, { ...options, clipboardText });
  }

  function hasFormFields(compiledHtml) {
    return /data-type="(text|paragraph|dropdown|toggle)FieldCommand"/.test(
      compiledHtml
    );
  }

  function dateToken(format, offset = "") {
    const fmt = format || "MM/dd/yyyy";
    return offset ? `{{date:${fmt}|${offset}}}` : `{{date:${fmt}}}`;
  }

  root.PvhSlashFormFields = {
    FIELD_TYPES,
    DATE_PRESETS,
    compileBody,
    extractFields,
    applyValues,
    applyValuesAsync,
    hasFormFields,
    formatDateTime,
    resolveDateConfig,
    validateOffset,
    dateToken,
    clipboardToken: () => "{{clipboard}}"
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
