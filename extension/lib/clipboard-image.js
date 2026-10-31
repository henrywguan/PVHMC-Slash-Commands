/**
 * Read an image from the system clipboard (e.g. after Win+Shift+S).
 */
(function (root) {
  async function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  /**
   * @returns {Promise<string>} data URL
   */
  async function readClipboardImageAsDataUrl() {
    if (!navigator.clipboard?.read) {
      throw new Error("Clipboard image read is not available in this browser.");
    }

    let items;
    try {
      items = await navigator.clipboard.read();
    } catch (err) {
      const msg = err?.message || String(err);
      if (/denied|permission/i.test(msg)) {
        throw new Error(
          "Clipboard permission denied. Allow clipboard access for this extension, then try again."
        );
      }
      throw new Error(msg || "Could not read the clipboard.");
    }

    for (const item of items) {
      const type = (item.types || []).find((t) => t.startsWith("image/"));
      if (!type) continue;
      const blob = await item.getType(type);
      return blobToDataUrl(blob);
    }

    throw new Error(
      "No image on the clipboard. Press Win+Shift+S, snip the area, then try again."
    );
  }

  root.PvhClipboardImage = { readClipboardImageAsDataUrl };
})(typeof globalThis !== "undefined" ? globalThis : self);
