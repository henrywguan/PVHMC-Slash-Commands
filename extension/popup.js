import {
  getCommands,
  getSettings,
  saveSettings
} from "./lib/storage.js";

const enabledEl = document.getElementById("enabled");
const triggerEl = document.getElementById("trigger");
const triggerLabel = document.getElementById("trigger-label");
const listEl = document.getElementById("list");
const countEl = document.getElementById("count");

async function refresh() {
  const [commands, settings] = await Promise.all([getCommands(), getSettings()]);
  enabledEl.checked = settings.enabled !== false;
  triggerEl.value = settings.trigger || "/";
  triggerLabel.textContent = settings.trigger || "/";
  countEl.textContent = `${commands.length}`;
  listEl.innerHTML = commands
    .map(
      (c) => `<li><span class="sc">${escape(c.shortcut)}</span><span>${escape(
        c.name
      )}</span></li>`
    )
    .join("");
}

function escape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

enabledEl.addEventListener("change", async () => {
  await saveSettings({ enabled: enabledEl.checked });
});

triggerEl.addEventListener("change", async () => {
  const trigger = (triggerEl.value || "/").slice(0, 3);
  triggerEl.value = trigger;
  triggerLabel.textContent = trigger;
  await saveSettings({ trigger });
});

document.getElementById("open-options").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

const versionEl = document.getElementById("ext-version");
if (versionEl) {
  versionEl.textContent = chrome.runtime.getManifest().version;
}

refresh();
