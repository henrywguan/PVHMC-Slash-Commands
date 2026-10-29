/**
 * Insert expanded text into the active editable element.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PvhSlashExpand = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function () {
  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA") return !el.disabled && !el.readOnly;
    if (tag === "INPUT") {
      const type = (el.type || "text").toLowerCase();
      return (
        ["text", "search", "email", "url", "tel", "password"].includes(type) &&
        !el.disabled &&
        !el.readOnly
      );
    }
    return false;
  }

  function deepestEditable(node) {
    let el = node;
    while (el && el !== document.documentElement) {
      if (isEditable(el)) return el;
      el = el.parentElement;
    }
    return null;
  }

  function dispatchInput(el) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * Replace `replaceLength` characters before the caret with `text`.
   * For contenteditable, uses a simple text-node / selection approach.
   */
  function insertAtCaret(el, text, replaceLength = 0) {
    if (!el) return false;

    if (el.isContentEditable) {
      const sel = el.ownerDocument.getSelection();
      if (!sel || !sel.rangeCount) return false;
      const range = sel.getRangeAt(0);
      if (replaceLength > 0) {
        // Expand range backward by replaceLength within the same text node when possible.
        const { startContainer, startOffset } = range;
        if (startContainer.nodeType === Node.TEXT_NODE) {
          const from = Math.max(0, startOffset - replaceLength);
          range.setStart(startContainer, from);
        }
      }
      range.deleteContents();
      const node = el.ownerDocument.createTextNode(text);
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      dispatchInput(el);
      return true;
    }

    if ("value" in el && typeof el.selectionStart === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const from = Math.max(0, start - replaceLength);
      const before = el.value.slice(0, from);
      const after = el.value.slice(end);
      el.value = before + text + after;
      const caret = before.length + text.length;
      el.selectionStart = el.selectionEnd = caret;
      dispatchInput(el);
      return true;
    }

    return false;
  }

  return { isEditable, deepestEditable, insertAtCaret };
});
