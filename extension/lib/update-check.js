/**
 * Compare the installed extension version to GitHub main and download updates.
 * Shortcuts live in chrome.storage.local and are not touched by this flow.
 *
 * Private repos need a read-only GitHub token (Settings → GitHub updates).
 * Public repos work without a token.
 */

export const UPDATE_REPO = {
  owner: "henrywguan",
  name: "PVHMC-Slash-Commands",
  branch: "main"
};

const TOKEN_KEY = "githubUpdateToken";
const RESULT_KEY = "updateCheck";

export function compareVersions(a, b) {
  const pa = String(a || "0")
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0")
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d > 0) return 1;
    if (d < 0) return -1;
  }
  return 0;
}

export async function getGithubUpdateToken() {
  const data = await chrome.storage.local.get(TOKEN_KEY);
  return String(data[TOKEN_KEY] || "").trim();
}

export async function setGithubUpdateToken(token) {
  const value = String(token || "").trim();
  if (!value) await chrome.storage.local.remove(TOKEN_KEY);
  else await chrome.storage.local.set({ [TOKEN_KEY]: value });
  return value;
}

export async function getUpdateCheckResult() {
  const data = await chrome.storage.local.get(RESULT_KEY);
  return data[RESULT_KEY] || null;
}

async function saveUpdateCheckResult(result) {
  await chrome.storage.local.set({ [RESULT_KEY]: result });
  return result;
}

function apiHeaders(token) {
  const headers = {
    Accept: "application/vnd.github.raw+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * @returns {Promise<{
 *   localVersion: string,
 *   remoteVersion: string|null,
 *   newer: boolean,
 *   checkedAt: string,
 *   error: string|null
 * }>}
 */
export async function checkForUpdate() {
  const localVersion = chrome.runtime.getManifest().version;
  const token = await getGithubUpdateToken();
  const checkedAt = new Date().toISOString();

  try {
    const url = `https://api.github.com/repos/${UPDATE_REPO.owner}/${UPDATE_REPO.name}/contents/extension/manifest.json?ref=${UPDATE_REPO.branch}`;
    const res = await fetch(url, { headers: apiHeaders(token) });
    if (res.status === 404 || res.status === 401 || res.status === 403) {
      const hint = token
        ? "GitHub denied access. Check that the token can read this repository."
        : "Could not read GitHub (repo may be private). Add a read-only GitHub token in Settings.";
      return saveUpdateCheckResult({
        localVersion,
        remoteVersion: null,
        newer: false,
        checkedAt,
        error: hint
      });
    }
    if (!res.ok) {
      throw new Error(`GitHub returned ${res.status}`);
    }
    const remote = await res.json();
    const remoteVersion = String(remote.version || "");
    if (!remoteVersion) throw new Error("Remote manifest missing version");

    return saveUpdateCheckResult({
      localVersion,
      remoteVersion,
      newer: compareVersions(remoteVersion, localVersion) > 0,
      checkedAt,
      error: null
    });
  } catch (err) {
    return saveUpdateCheckResult({
      localVersion,
      remoteVersion: null,
      newer: false,
      checkedAt,
      error: err?.message || String(err)
    });
  }
}

/**
 * Download a zip of the repo (main branch). Caller must tell the user to
 * replace the existing load-unpacked `extension/` folder in place.
 */
export async function downloadUpdatePackage() {
  const token = await getGithubUpdateToken();
  const url = `https://api.github.com/repos/${UPDATE_REPO.owner}/${UPDATE_REPO.name}/zipball/${UPDATE_REPO.branch}`;
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(
      res.status === 404 || res.status === 401 || res.status === 403
        ? "Download failed — private repo needs a valid read token in Settings."
        : `Download failed (${res.status})`
    );
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const filename = `PVHMC-Slash-Commands-${chrome.runtime.getManifest().version}-update.zip`;

  try {
    const downloadId = await chrome.downloads.download({
      url: objectUrl,
      filename,
      saveAs: true,
      conflictAction: "uniquify"
    });
    return { downloadId, filename };
  } finally {
    // Revoke after Chrome has a chance to start the download.
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  }
}
