/**
 * Compare the installed extension version to GitHub main and download updates.
 * Shortcuts live in chrome.storage.local and are not touched by this flow.
 */

export const UPDATE_REPO = {
  owner: "henrywguan",
  name: "PVHMC-Slash-Commands",
  branch: "main"
};

const RESULT_KEY = "updateCheck";
const LEGACY_TOKEN_KEY = "githubUpdateToken";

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

export async function getUpdateCheckResult() {
  const data = await chrome.storage.local.get(RESULT_KEY);
  return data[RESULT_KEY] || null;
}

async function saveUpdateCheckResult(result) {
  await chrome.storage.local.set({ [RESULT_KEY]: result });
  return result;
}

/** Drop any previously saved Settings token (feature removed). */
export async function clearLegacyGithubToken() {
  await chrome.storage.local.remove(LEGACY_TOKEN_KEY);
}

function apiHeaders() {
  return {
    Accept: "application/vnd.github.raw+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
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
  await clearLegacyGithubToken();
  const localVersion = chrome.runtime.getManifest().version;
  const checkedAt = new Date().toISOString();

  try {
    const url = `https://api.github.com/repos/${UPDATE_REPO.owner}/${UPDATE_REPO.name}/contents/extension/manifest.json?ref=${UPDATE_REPO.branch}`;
    const res = await fetch(url, { headers: apiHeaders() });
    if (res.status === 404 || res.status === 401 || res.status === 403) {
      return saveUpdateCheckResult({
        localVersion,
        remoteVersion: null,
        newer: false,
        checkedAt,
        error:
          "Could not read GitHub (repo may be private). Use a manual download from the repo, or ask Henry for the latest zip."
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
  await clearLegacyGithubToken();
  const url = `https://api.github.com/repos/${UPDATE_REPO.owner}/${UPDATE_REPO.name}/zipball/${UPDATE_REPO.branch}`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    }
  });
  if (!res.ok) {
    throw new Error(
      res.status === 404 || res.status === 401 || res.status === 403
        ? "Download failed — GitHub may require sign-in for this private repo. Ask Henry for the latest zip or download while signed into GitHub."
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
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  }
}
