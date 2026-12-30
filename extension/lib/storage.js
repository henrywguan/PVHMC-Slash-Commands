/**
 * chrome.storage.local helpers for slash-command library.
 */

const STORAGE_KEY = "commands";
const SETTINGS_KEY = "settings";
const SEED_VERSION_KEY = "commandsSeedVersion";

/** Bump when replacing the bundled sample library so updates re-seed once. */
export const COMMANDS_SEED_VERSION = 2;

const DEFAULT_SETTINGS = {
  trigger: "/",
  enabled: true,
  /** @type {'auto'|'ppocr'|'tesseract'|'trocr'} */
  ocrEngine: "auto",
  /** @type {'auto'|'document'|'handwriting'} */
  ocrProfile: "auto",
  /** @type {'current'|'flat'|'dark'|'glass'|'contrast'|'night'|'compact'} */
  theme: "current"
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

/**
 * Seed the shortcut library from bundled samples.
 * - Empty library → always seed
 * - Seed version behind COMMANDS_SEED_VERSION → replace with the new template set
 */
export async function seedIfEmpty(sampleCommands) {
  const data = await chrome.storage.local.get([
    STORAGE_KEY,
    SEED_VERSION_KEY,
    SETTINGS_KEY
  ]);
  const existing = Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
  const seedVersion = Number(data[SEED_VERSION_KEY] || 0);

  if (existing.length > 0 && seedVersion >= COMMANDS_SEED_VERSION) {
    return existing;
  }

  const settings = { ...DEFAULT_SETTINGS, ...(data[SETTINGS_KEY] || {}) };
  await chrome.storage.local.set({
    [STORAGE_KEY]: sampleCommands,
    [SEED_VERSION_KEY]: COMMANDS_SEED_VERSION,
    [SETTINGS_KEY]: settings
  });
  return sampleCommands;
}
