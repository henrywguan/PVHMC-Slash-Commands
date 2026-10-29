import {
  getCommands,
  upsertCommand,
  deleteCommand
} from "./lib/storage.js";

const libraryEl = document.getElementById("library");
const form = document.getElementById("editor-form");
const editorTitle = document.getElementById("editor-title");

function uuid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `cmd-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function showView(name) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("is-active"));
  document.querySelectorAll(".nav").forEach((n) => n.classList.remove("is-active"));
  document.getElementById(`view-${name}`)?.classList.add("is-active");
  document.querySelector(`.nav[data-view="${name}"]`)?.classList.add("is-active");
}

function escape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function renderLibrary() {
  const commands = await getCommands();
  if (!commands.length) {
    libraryEl.innerHTML =
      `<div class="card"><div>No commands yet. Create one to get started.</div></div>`;
    return;
  }
  libraryEl.innerHTML = commands
    .map(
      (c) => `<article class="card" data-id="${escape(c.id)}">
        <div>
          <div><span class="sc">${escape(c.shortcut)}</span>${escape(c.name)}</div>
          <div class="meta">${escape(c.category || "General")}</div>
        </div>
        <div class="btns">
          <button type="button" data-act="edit">Edit</button>
          <button type="button" class="danger" data-act="delete">Delete</button>
        </div>
      </article>`
    )
    .join("");

  libraryEl.querySelectorAll(".card").forEach((card) => {
    const id = card.dataset.id;
    card.querySelector('[data-act="edit"]').addEventListener("click", async () => {
      const cmd = (await getCommands()).find((c) => c.id === id);
      if (cmd) openEditor(cmd);
    });
    card.querySelector('[data-act="delete"]').addEventListener("click", async () => {
      if (!confirm("Delete this command?")) return;
      await deleteCommand(id);
      await renderLibrary();
    });
  });
}

function openEditor(cmd) {
  document.getElementById("cmd-id").value = cmd?.id || "";
  document.getElementById("cmd-name").value = cmd?.name || "";
  document.getElementById("cmd-shortcut").value = cmd?.shortcut || "/";
  document.getElementById("cmd-category").value = cmd?.category || "Remedyforce";
  document.getElementById("cmd-body").value = cmd?.body || "";
  editorTitle.textContent = cmd?.id ? "Edit command" : "New command";
  showView("editor");
}

document.querySelectorAll(".nav").forEach((btn) => {
  btn.addEventListener("click", () => showView(btn.dataset.view));
});

document.getElementById("new-command").addEventListener("click", () => {
  openEditor({
    id: "",
    name: "",
    shortcut: "/",
    category: "Remedyforce",
    body: ""
  });
});

document.getElementById("cancel-edit").addEventListener("click", () => {
  showView("library");
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
});

document.getElementById("save-command").addEventListener("click", async () => {
  const shortcut = document.getElementById("cmd-shortcut").value.trim();
  const name = document.getElementById("cmd-name").value.trim();
  const body = document.getElementById("cmd-body").value;
  if (!shortcut || !name || !body) {
    alert("Name, shortcut, and body are required.");
    return;
  }
  const command = {
    id: document.getElementById("cmd-id").value || uuid(),
    name,
    shortcut: shortcut.startsWith("/") ? shortcut : `/${shortcut}`,
    category: document.getElementById("cmd-category").value.trim() || "General",
    body
  };
  await upsertCommand(command);
  await renderLibrary();
  showView("library");
});

const versionEl = document.getElementById("ext-version");
if (versionEl) {
  versionEl.textContent = chrome.runtime.getManifest().version;
}

renderLibrary();
