import {
  getCommands,
  saveCommands,
  upsertCommand,
  deleteCommand,
  getSettings,
  saveSettings
} from "./lib/storage.js";

const FF = globalThis.PvhSlashFormFields;
const Expand = globalThis.PvhSlashExpand;
const Hotkeys = globalThis.PvhWorkflowHotkeys;

const listEl = document.getElementById("shortcut-list");
const countEl = document.getElementById("list-count");
const searchEl = document.getElementById("search");
const emptyState = document.getElementById("empty-state");
const editorPanel = document.getElementById("editor-panel");
const settingsDialog = document.getElementById("settings-dialog");
const datetimeDialog = document.getElementById("datetime-dialog");
const testInput = document.getElementById("test-input");
const hotkeyListEl = document.getElementById("workflow-hotkey-list");
const bodyEl = () => document.getElementById("cmd-body");

let commands = [];
let selectedId = null;
let settings = { trigger: "/", enabled: true };
let selectedDateFormat = "MM/dd/yyyy";
/** @type {Record<string, {ctrl:boolean,alt:boolean,shift:boolean,key:string}>} */
let draftHotkeys = {};
let recordingHotkeyId = null;

function uuid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `cmd-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function escape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function refresh() {
  commands = await getCommands();
  settings = await getSettings();
  renderList();
  if (selectedId) {
    const cmd = commands.find((c) => c.id === selectedId);
    if (cmd) openEditor(cmd, { keepSelection: true });
    else showEmpty();
  }
}

function filteredCommands() {
  const q = searchEl.value.trim().toLowerCase();
  if (!q) return commands;
  return commands.filter(
    (c) =>
      c.shortcut.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      (c.body || "").toLowerCase().includes(q)
  );
}

function renderList() {
  const items = filteredCommands();
  countEl.textContent = String(commands.length);
  if (!items.length) {
    listEl.innerHTML = `<button type="button" class="shortcut-item" disabled><span class="empty-list">${
      commands.length ? "No matches." : "No shortcuts yet. Add one to get started."
    }</span></button>`;
    return;
  }
  listEl.innerHTML = items
    .map(
      (c) => `<button type="button" class="shortcut-item${
        c.id === selectedId ? " is-active" : ""
      }" data-id="${escape(c.id)}" role="listitem">
        <span class="sc">${escape(c.shortcut)}</span>
        <span class="nm">${escape(c.name)}</span>
      </button>`
    )
    .join("");

  listEl.querySelectorAll(".shortcut-item[data-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cmd = commands.find((c) => c.id === btn.dataset.id);
      if (cmd) openEditor(cmd);
    });
  });
}

function showEmpty() {
  selectedId = null;
  emptyState.hidden = false;
  editorPanel.hidden = true;
  renderList();
}

function openEditor(cmd, { keepSelection = false } = {}) {
  selectedId = cmd.id || null;
  emptyState.hidden = true;
  editorPanel.hidden = false;
  document.getElementById("editor-title").textContent = cmd.id
    ? "Edit shortcut"
    : "New shortcut";
  document.getElementById("cmd-id").value = cmd.id || "";
  document.getElementById("cmd-name").value = cmd.name || "";
  document.getElementById("cmd-shortcut").value = cmd.shortcut || "/";
  document.getElementById("cmd-body").value = cmd.body || "";
  document.getElementById("delete-command").hidden = !cmd.id;
  if (!keepSelection) renderList();
}

function blankCommand() {
  return {
    id: "",
    name: "",
    shortcut: "/",
    body: ""
  };
}

document.getElementById("add-shortcut").addEventListener("click", () => {
  openEditor(blankCommand());
});
document.getElementById("empty-create").addEventListener("click", () => {
  openEditor(blankCommand());
});

searchEl.addEventListener("input", renderList);

document.getElementById("save-command").addEventListener("click", async () => {
  const shortcut = document.getElementById("cmd-shortcut").value.trim();
  const name = document.getElementById("cmd-name").value.trim();
  const body = document.getElementById("cmd-body").value;
  if (!shortcut || !name || !body) {
    alert("Name, shortcut, and message are required.");
    return;
  }
  const command = {
    id: document.getElementById("cmd-id").value || uuid(),
    name,
    shortcut: shortcut.startsWith("/") || shortcut.startsWith(settings.trigger || "/")
      ? shortcut
      : `/${shortcut.replace(/^\/*/, "")}`,
    body
  };
  await upsertCommand(command);
  selectedId = command.id;
  await refresh();
});

document.getElementById("delete-command").addEventListener("click", async () => {
  const id = document.getElementById("cmd-id").value;
  if (!id) return;
  if (!confirm("Delete this shortcut?")) return;
  await deleteCommand(id);
  showEmpty();
  await refresh();
});

document.getElementById("editor-form").addEventListener("submit", (e) => {
  e.preventDefault();
});

document.getElementById("export-list").addEventListener("click", async () => {
  const data = {
    exportedAt: new Date().toISOString(),
    extension: "PVHMC Slash Commands",
    commands: await getCommands()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pvhmc-slash-commands-${new Date()
    .toISOString()
    .slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById("import-list").addEventListener("click", () => {
  document.getElementById("import-file").click();
});

document.getElementById("import-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incoming = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.commands)
        ? parsed.commands
        : null;
    if (!incoming) {
      alert("JSON must be an array of commands or { commands: [...] }.");
      return;
    }
    const normalized = incoming
      .filter((c) => c && c.shortcut && c.name && c.body != null)
      .map((c) => ({
        id: c.id || uuid(),
        name: String(c.name),
        shortcut: String(c.shortcut),
        body: String(c.body)
      }));
    if (!normalized.length) {
      alert("No valid shortcuts found in that file.");
      return;
    }
    const proceed = confirm(
      `Import ${normalized.length} shortcut(s)?\n\nOK = continue\nCancel = abort`
    );
    if (!proceed) return;
    const replaceAll = confirm(
      "How should import apply?\n\nOK = replace the entire library\nCancel = merge (update matching shortcuts, keep the rest)"
    );
    if (replaceAll) {
      await saveCommands(normalized);
    } else {
      const byShortcut = new Map(commands.map((c) => [c.shortcut, c]));
      for (const c of normalized) byShortcut.set(c.shortcut, c);
      await saveCommands([...byShortcut.values()]);
    }
    selectedId = null;
    showEmpty();
    await refresh();
  } catch (err) {
    alert(`Import failed: ${err.message || err}`);
  }
});

function cloneHotkeyMap(saved) {
  const merged = Hotkeys.mergeBindings(saved);
  const map = {};
  merged.forEach((row) => {
    map[row.id] = {
      ctrl: !!row.ctrl,
      alt: !!row.alt,
      shift: !!row.shift,
      key: row.key
    };
  });
  return map;
}

function ensureDraftHotkey(id) {
  if (!draftHotkeys[id]) {
    const row = Hotkeys.mergeBindings(draftHotkeys).find((r) => r.id === id);
    draftHotkeys[id] = {
      ctrl: !!row?.ctrl,
      alt: !!row?.alt,
      shift: !!row?.shift,
      key: row?.key || ""
    };
  }
  return draftHotkeys[id];
}

function renderWorkflowHotkeys() {
  if (!hotkeyListEl || !Hotkeys) return;
  const rows = Hotkeys.mergeBindings(draftHotkeys);
  hotkeyListEl.innerHTML = rows
    .map((row) => {
      const recording = recordingHotkeyId === row.id;
      const combo = Hotkeys.formatBinding(row);
      return `<div class="workflow-hotkey-row" data-id="${escape(row.id)}">
        <div class="workflow-hotkey-label">${escape(row.label)}</div>
        <div class="workflow-hotkey-editors" role="group" aria-label="${escape(
          row.label
        )} modifiers">
          <label class="workflow-hotkey-mod"><input type="checkbox" data-mod="ctrl" data-id="${escape(
            row.id
          )}" ${row.ctrl ? "checked" : ""} /> Ctrl</label>
          <label class="workflow-hotkey-mod"><input type="checkbox" data-mod="alt" data-id="${escape(
            row.id
          )}" ${row.alt ? "checked" : ""} /> Alt</label>
          <label class="workflow-hotkey-mod"><input type="checkbox" data-mod="shift" data-id="${escape(
            row.id
          )}" ${row.shift ? "checked" : ""} /> Shift</label>
          <input
            type="text"
            class="workflow-hotkey-key"
            data-id="${escape(row.id)}"
            maxlength="1"
            value="${escape((row.key || "").toUpperCase())}"
            aria-label="Letter key"
            placeholder="Key"
          />
        </div>
        <code class="workflow-hotkey-combo${recording ? " is-recording" : ""}">${
          recording ? "Press Ctrl+Alt+letter…" : escape(combo)
        }</code>
        <button type="button" class="btn-cancel workflow-hotkey-change" data-id="${escape(
          row.id
        )}">${recording ? "Listening…" : "Record"}</button>
      </div>`;
    })
    .join("");
}

function stopHotkeyRecording() {
  recordingHotkeyId = null;
  renderWorkflowHotkeys();
}

function onHotkeyCapture(e) {
  if (!recordingHotkeyId) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    stopHotkeyRecording();
    return;
  }
  // Ignore bare modifier presses; wait for the letter while Ctrl/Alt may both be held.
  if (!e.ctrlKey && !e.altKey) return;
  const key = Hotkeys?.keyFromEvent?.(e) || "";
  if (!key) {
    // Live preview of held modifiers before the letter arrives.
    const comboEl = hotkeyListEl?.querySelector(
      `.workflow-hotkey-row[data-id="${CSS.escape(recordingHotkeyId)}"] .workflow-hotkey-combo`
    );
    if (comboEl) {
      const parts = [];
      if (e.ctrlKey) parts.push("Ctrl");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      parts.push("…");
      comboEl.textContent = parts.join("+");
    }
    return;
  }

  e.preventDefault();
  e.stopPropagation();
  // Explicitly keep BOTH Ctrl and Alt when held (Chrome shortcuts page cannot).
  draftHotkeys[recordingHotkeyId] = {
    ctrl: !!e.ctrlKey,
    alt: !!e.altKey,
    shift: !!e.shiftKey,
    key
  };
  recordingHotkeyId = null;
  renderWorkflowHotkeys();
}

document.getElementById("open-settings").addEventListener("click", async () => {
  const s = await getSettings();
  document.getElementById("set-enabled").checked = s.enabled !== false;
  document.getElementById("set-trigger").value = s.trigger || "/";
  draftHotkeys = cloneHotkeyMap(s.workflowHotkeys);
  recordingHotkeyId = null;
  renderWorkflowHotkeys();
  settingsDialog.showModal();
});

document.getElementById("settings-form").addEventListener("submit", async (e) => {
  const submitter = e.submitter;
  if (submitter?.value === "cancel") return;
  e.preventDefault();
  const trigger = (document.getElementById("set-trigger").value || "/").slice(0, 3);
  settings = await saveSettings({
    enabled: document.getElementById("set-enabled").checked,
    trigger,
    workflowHotkeys: draftHotkeys
  });
  recordingHotkeyId = null;
  settingsDialog.close();
});

hotkeyListEl?.addEventListener("click", (e) => {
  const btn = e.target.closest?.(".workflow-hotkey-change");
  if (!btn) return;
  recordingHotkeyId = btn.getAttribute("data-id");
  renderWorkflowHotkeys();
});

hotkeyListEl?.addEventListener("change", (e) => {
  const mod = e.target?.dataset?.mod;
  const id = e.target?.dataset?.id;
  if (!mod || !id || e.target.type !== "checkbox") return;
  const binding = ensureDraftHotkey(id);
  binding[mod] = !!e.target.checked;
  // Require at least one of Ctrl/Alt so the combo stays usable.
  if (!binding.ctrl && !binding.alt) {
    binding.ctrl = true;
  }
  recordingHotkeyId = null;
  renderWorkflowHotkeys();
});

hotkeyListEl?.addEventListener("input", (e) => {
  const input = e.target?.classList?.contains("workflow-hotkey-key")
    ? e.target
    : null;
  if (!input) return;
  const id = input.dataset.id;
  if (!id) return;
  const binding = ensureDraftHotkey(id);
  const key = Hotkeys.normalizeKey(input.value);
  binding.key = key;
  input.value = key ? key.toUpperCase() : "";
  // Keep combo preview in sync without full re-render (preserves focus).
  const comboEl = input
    .closest(".workflow-hotkey-row")
    ?.querySelector(".workflow-hotkey-combo");
  if (comboEl) comboEl.textContent = Hotkeys.formatBinding(binding);
});

document.getElementById("reset-workflow-hotkeys")?.addEventListener("click", () => {
  draftHotkeys = cloneHotkeyMap(null);
  recordingHotkeyId = null;
  renderWorkflowHotkeys();
});

document.getElementById("open-chrome-shortcuts")?.addEventListener("click", () => {
  // chrome:// URLs cannot be opened via <a>; use tabs API.
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});

document.addEventListener("keydown", onHotkeyCapture, true);

function insertAtCursor(textarea, text) {
  Expand.insertAtCaret(textarea, text, 0);
  textarea.focus();
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function currentDateFormat() {
  if (document.getElementById("dt-custom-toggle").checked) {
    return document.getElementById("dt-custom-format").value.trim() || "MM/dd/yyyy";
  }
  return selectedDateFormat;
}

function refreshDatePreview() {
  const format = currentDateFormat();
  const offset = document.getElementById("dt-offset").value;
  const preview = FF.resolveDateConfig({ format, offset });
  document.getElementById("datetime-preview-value").textContent = preview;
}

function renderDateFormatList() {
  const list = document.getElementById("dt-format-list");
  const now = new Date();
  list.innerHTML = FF.DATE_PRESETS.map((preset) => {
    const sample = FF.formatDateTime(now, preset.value);
    const active = preset.value === selectedDateFormat ? " is-active" : "";
    return `<button type="button" class="dt-format-option${active}" data-format="${escape(
      preset.value
    )}">
      <input type="radio" name="dt-format" ${
        preset.value === selectedDateFormat ? "checked" : ""
      } tabindex="-1" />
      <span class="name">${escape(preset.label)}</span>
      <span class="sample">${escape(sample)}</span>
    </button>`;
  }).join("");

  list.querySelectorAll(".dt-format-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedDateFormat = btn.dataset.format;
      renderDateFormatList();
      refreshDatePreview();
    });
  });
}

const formfieldDialog = document.getElementById("formfield-dialog");

const FORM_FIELD_META = {
  text: {
    title: "Text Field",
    intro:
      "Adds a single-line blank. When the shortcut expands, the user will be asked to fill in this field."
  },
  paragraph: {
    title: "Paragraph Field",
    intro:
      "Adds a multi-line blank for longer notes. When the shortcut expands, the user will be asked to fill it in."
  },
  dropdown: {
    title: "Dropdown Field",
    intro:
      "Adds a multiple-choice blank. When the shortcut expands, the user picks one of the choices you list."
  },
  toggle: {
    title: "Toggle Section",
    intro:
      "Wraps an optional block. When the shortcut expands, the user can turn this section on or off."
  }
};

function openFormFieldDialog(kind) {
  const meta = FORM_FIELD_META[kind];
  document.getElementById("ff-kind").value = kind;
  document.getElementById("formfield-title").textContent = meta.title;
  document.getElementById("formfield-intro").textContent = meta.intro;
  document.getElementById("ff-name").value = "";
  document.getElementById("ff-options").value = "";
  document.getElementById("ff-options-wrap").hidden = kind !== "dropdown";
  formfieldDialog.showModal();
  document.getElementById("ff-name").focus();
}

document.getElementById("insert-text-field").addEventListener("click", () => {
  openFormFieldDialog("text");
});
document
  .getElementById("insert-paragraph-field")
  .addEventListener("click", () => openFormFieldDialog("paragraph"));
document
  .getElementById("insert-dropdown-field")
  .addEventListener("click", () => openFormFieldDialog("dropdown"));
document
  .getElementById("insert-toggle-field")
  .addEventListener("click", () => openFormFieldDialog("toggle"));

document.getElementById("formfield-form").addEventListener("submit", (e) => {
  const submitter = e.submitter;
  if (submitter?.value === "cancel") return;
  e.preventDefault();
  const kind = document.getElementById("ff-kind").value;
  const name = document.getElementById("ff-name").value.trim();
  if (!name) {
    alert("Field name is required.");
    return;
  }
  let token = "";
  if (kind === "text") token = `{{text:${name}}}`;
  else if (kind === "paragraph") token = `{{paragraph:${name}}}`;
  else if (kind === "dropdown") {
    const opts = document
      .getElementById("ff-options")
      .value.split(",")
      .map((o) => o.trim())
      .filter(Boolean);
    if (opts.length < 2) {
      alert("Enter at least two dropdown choices, separated by commas.");
      return;
    }
    token = `{{dropdown:${name}|${opts.join(",")}}}`;
  } else if (kind === "toggle") {
    token = `{{toggle:${name}}}\n\n{{/toggle:${name}}}`;
  }
  const ta = bodyEl();
  insertAtCursor(ta, token);
  if (kind === "toggle") {
    // Place caret between the toggle markers for easy editing.
    const startMarker = `{{toggle:${name}}}\n`;
    const pos = ta.value.lastIndexOf(startMarker) + startMarker.length;
    ta.selectionStart = ta.selectionEnd = pos;
  }
  formfieldDialog.close();
});

document.getElementById("insert-datetime").addEventListener("click", () => {
  selectedDateFormat = "MM/dd/yyyy";
  document.getElementById("dt-custom-toggle").checked = false;
  document.getElementById("dt-custom-format").value = "";
  document.getElementById("dt-offset").value = "";
  document.getElementById("dt-predefined-wrap").hidden = false;
  document.getElementById("dt-custom-wrap").hidden = true;
  renderDateFormatList();
  refreshDatePreview();
  datetimeDialog.showModal();
});

document.getElementById("dt-custom-toggle").addEventListener("change", (e) => {
  const custom = e.target.checked;
  document.getElementById("dt-predefined-wrap").hidden = custom;
  document.getElementById("dt-custom-wrap").hidden = !custom;
  refreshDatePreview();
});

document.getElementById("dt-custom-format").addEventListener("input", refreshDatePreview);
document.getElementById("dt-offset").addEventListener("input", refreshDatePreview);

document.getElementById("datetime-form").addEventListener("submit", (e) => {
  const submitter = e.submitter;
  if (submitter?.value === "cancel") return;
  e.preventDefault();
  const format = currentDateFormat();
  const offset = document.getElementById("dt-offset").value.trim();
  const check = FF.validateOffset(offset);
  if (!check.valid) {
    alert(`Invalid time offset near: ${check.invalidPart}`);
    return;
  }
  insertAtCursor(bodyEl(), FF.dateToken(format, offset));
  datetimeDialog.close();
});

document.getElementById("insert-clipboard").addEventListener("click", () => {
  insertAtCursor(bodyEl(), FF.clipboardToken());
  bodyEl().focus();
});

/** Lightweight expand in the options test box (no modal for form fields). */
testInput.addEventListener("keydown", async (e) => {
  if (!settings.enabled) return;
  if (e.key !== " " && e.key !== "Enter" && e.key !== "Tab") return;
  const trigger = settings.trigger || "/";
  const value = testInput.value;
  const pos = testInput.selectionStart;
  const before = value.slice(0, pos);
  const m = before.match(
    new RegExp(`(?:^|\\s)(${escapeReg(trigger)}[^\\s]+)$`)
  );
  if (!m) return;
  const token = m[1];
  const cmd = commands.find(
    (c) => c.shortcut.toLowerCase() === token.toLowerCase()
  );
  if (!cmd) return;
  e.preventDefault();
  const compiled = FF.compileBody(cmd.body || "");
  const { fields } = FF.extractFields(compiled);
  const defaults = {};
  fields.forEach((f) => {
    if (f.fieldType === "toggle") defaults[f.fieldName] = f.defaultEnabled !== false;
    else if (f.fieldType === "dropdown")
      defaults[f.fieldName] = f.options?.[0]?.content || f.options?.[0]?.name || "";
    else defaults[f.fieldName] = f.defaultValue || `[${f.fieldName}]`;
  });
  const text = await FF.applyValuesAsync(compiled, defaults);
  Expand.insertAtCaret(testInput, text, token.length);
});

function escapeReg(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

document.getElementById("ext-version").textContent =
  chrome.runtime.getManifest().version;

/** Load a classic script into the options page (extension origin — fetch is fine). */
async function loadOptionsScript(path) {
  const url = chrome.runtime.getURL(path);
  const code = await fetch(url).then((r) => {
    if (!r.ok) throw new Error(`Failed to load ${path}`);
    return r.text();
  });
  (0, eval)(code);
}

/** OCR an uploaded image and insert plain text into the Message field. */
async function ensureOptionsOcrEngine() {
  if (globalThis.PvhOcrEngine) return globalThis.PvhOcrEngine;
  // Thin client — recognition runs in the extension offscreen document.
  await loadOptionsScript("lib/ocr-engine.js");
  if (!globalThis.PvhOcrEngine) throw new Error("OCR engine missing");
  return globalThis.PvhOcrEngine;
}

document.getElementById("insert-ocr").addEventListener("click", () => {
  document.getElementById("ocr-file").click();
});

document.getElementById("ocr-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  const ta = bodyEl();
  if (!ta) {
    alert("Select or create a shortcut first.");
    return;
  }
  try {
    const Engine = await ensureOptionsOcrEngine();
    const dataUrl = await readFileAsDataUrl(file);
    const result = await Engine.recognize(dataUrl);
    const text = (result?.text || "").trim();
    if (!text) {
      alert("No text found in that image.");
      return;
    }
    insertAtCursor(ta, text);
    ta.focus();
  } catch (err) {
    alert(`OCR failed: ${err.message || err}`);
  }
});

refresh();
