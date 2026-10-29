/**
 * chrome.storage.local helpers for slash-command library.
 */

const STORAGE_KEY = "commands";
const SETTINGS_KEY = "settings";

const DEFAULT_SETTINGS = {
  trigger: "/",
  enabled: true
};

export async function getSettings() {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(data[SETTINGS_KEY] || {}) };
}

export async function saveSettings(settings) {
  const next = { ...(await getSettings()), ...settings };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function getCommands() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
}

export async function saveCommands(commands) {
  await chrome.storage.local.set({ [STORAGE_KEY]: commands });
  return commands;
}

export async function upsertCommand(command) {
  const commands = await getCommands();
  const idx = commands.findIndex((c) => c.id === command.id);
  if (idx >= 0) commands[idx] = command;
  else commands.push(command);
  await saveCommands(commands);
  return command;
}

export async function deleteCommand(id) {
  const commands = (await getCommands()).filter((c) => c.id !== id);
  await saveCommands(commands);
  return commands;
}

export async function seedIfEmpty(sampleCommands) {
  const existing = await getCommands();
  if (existing.length > 0) return existing;
  await saveCommands(sampleCommands);
  await saveSettings(DEFAULT_SETTINGS);
  return sampleCommands;
}
