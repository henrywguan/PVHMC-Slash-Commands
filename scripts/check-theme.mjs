/**
 * Theme picker checks: IDs, CSS scoping, and 4.5:1 contrast on new themes.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const THEMES = ["current", "flat", "dark", "glass", "contrast", "night", "compact"];
const NEW_THEMES = THEMES.filter((id) => id !== "current" && id !== "compact");

function fail(msg) {
  console.error(msg);
  process.exitCode = 1;
}

function lin(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const L1 = lum(a);
  const L2 = lum(b);
  const [hi, lo] = L1 > L2 ? [L1, L2] : [L2, L1];
  return (hi + 0.05) / (lo + 0.05);
}

const themesCss = read("extension/themes.css");
const optionsHtml = read("extension/options.html");
const storage = read("extension/lib/storage.js");
const themeJs = read("extension/lib/theme.js");
const manifest = JSON.parse(read("extension/manifest.json"));
const formModal = read("extension/content/form-modal.js");

if (/:root\b/.test(themesCss.replace(/\/\*[\s\S]*?\*\//g, ""))) {
  fail("themes.css must not target :root (would leak onto hospital pages)");
}

for (const id of THEMES) {
  if (!optionsHtml.includes(`value="${id}"`)) fail(`options picker missing ${id}`);
  if (!themeJs.includes(`"${id}"`)) fail(`theme.js missing ${id}`);
}
if (optionsHtml.includes("clinical-blue") || optionsHtml.includes("Clinical blue")) {
  fail("Clinical blue must stay out of the picker");
}
if (!storage.includes('theme: "current"')) fail("default theme must be current");
if (manifest.version !== "0.8.19") fail(`expected version 0.8.19, got ${manifest.version}`);
if (!manifest.content_scripts[0].css.includes("themes.css")) {
  fail("content scripts must load themes.css");
}
if (!manifest.content_scripts[0].js.includes("lib/theme.js")) {
  fail("content scripts must load lib/theme.js");
}
if (!/Backdrop clicks must not dismiss/.test(formModal) || !/Escape is swallowed/.test(formModal)) {
  fail("form modal no-dismiss behavior comments missing");
}

function blockFor(theme) {
  const re = new RegExp(
    `html\\.pvh-theme-root\\[data-pvh-theme="${theme}"\\][\\s\\S]*?\\{([\\s\\S]*?)\\n\\}`
  );
  const m = themesCss.match(re);
  if (!m) {
    fail(`missing token block for ${theme}`);
    return {};
  }
  const tokens = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/);
    if (kv) tokens[kv[1]] = kv[2];
  }
  return tokens;
}

const pairs = [
  ["ink", "panel"],
  ["ink", "bg"],
  ["muted", "panel"],
  ["muted", "bg"],
  ["label", "panel"],
  ["on-header", "header"],
  ["ocr-ink", "ocr-dialog"],
  ["ocr-muted", "ocr-dialog"],
  ["ocr-ink", "solid-surface"],
  ["slash-ink", "slash-bg"],
  ["slash-muted", "slash-bg"],
  ["slash-brand", "slash-bg"]
];

for (const theme of NEW_THEMES) {
  const tokens = blockFor(theme);
  for (const [fg, bg] of pairs) {
    if (!tokens[fg] || !tokens[bg]) {
      fail(`${theme} missing ${fg} or ${bg}`);
      continue;
    }
    const ratio = contrast(tokens[fg], tokens[bg]);
    if (ratio < 4.5) {
      fail(`${theme} ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
    }
  }
}

if (!process.exitCode) console.log("theme checks passed");
