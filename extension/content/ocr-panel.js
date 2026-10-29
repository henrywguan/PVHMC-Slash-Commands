/**
 * In-page OCR panel: region capture / upload, confidence highlights, SAR checklist.
 */
(function (root) {
  const Engine = () => root.PvhOcrEngine;
  const Sar = () => root.PvhSarTemplate;

  let rootEl = null;
  let lastResult = null;
  let lastChecklist = null;
  let sarTemplate = null;
  let insertTarget = null;

  function ensureLibsLoaded() {
    // ocr-engine + sar-template are injected as content_scripts (isolated world).
    if (!Engine() || !Sar()) {
      return Promise.reject(
        new Error("OCR libraries missing from content script world")
      );
    }
    return Promise.resolve();
  }

  function loadCssOnce() {
    const id = "pvh-ocr-panel-css";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL("content/ocr-panel.css");
    document.documentElement.appendChild(link);
  }

  async function loadSarTemplate() {
    if (sarTemplate) return sarTemplate;
    const url = chrome.runtime.getURL("data/templates/sar.json");
    const res = await fetch(url);
    sarTemplate = await res.json();
    return sarTemplate;
  }

  function setStatus(msg) {
    const el = rootEl?.querySelector("[data-ocr-status]");
    if (el) el.textContent = msg || "";
  }

  function renderChecklist(result) {
    const box = rootEl.querySelector("[data-ocr-checklist]");
    if (!box) return;
    if (!result) {
      box.innerHTML =
        `<div class="pvh-ocr-check-item empty"><span class="mark">·</span><div>Run OCR to populate the checklist.</div></div>`;
      return;
    }
    box.innerHTML = result.fields
      .map((f) => {
        const mark =
          f.status === "missing"
            ? "!"
            : f.status === "warn"
              ? "!"
              : f.status === "empty"
                ? "·"
                : "✓";
        const issues = (f.issues || [])
          .map((i) => `<div class="meta">${escapeHtml(i)}</div>`)
          .join("");
        return `<div class="pvh-ocr-check-item ${escapeHtml(f.status)}">
          <span class="mark">${mark}</span>
          <div>
            <div><strong>${escapeHtml(f.label)}</strong>: ${escapeHtml(
          f.value || "—"
        )}</div>
            ${issues}
          </div>
        </div>`;
      })
      .join("");
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ensurePanel() {
    loadCssOnce();
    if (rootEl) return rootEl;
    rootEl = document.createElement("div");
    rootEl.className = "pvh-ocr-root";
    rootEl.setAttribute("data-pvh-slash", "ocr-panel");
    rootEl.innerHTML = `
      <div class="pvh-ocr-head">
        <strong>OCR · System Access Request</strong>
        <button type="button" data-ocr-close title="Close">×</button>
      </div>
      <div class="pvh-ocr-body">
        <div class="pvh-ocr-actions">
          <button type="button" class="primary" data-ocr-region>Select region</button>
          <button type="button" class="secondary" data-ocr-upload>Upload image</button>
        </div>
        <input type="file" accept="image/*" data-ocr-file hidden />
        <div>
          <div class="pvh-ocr-label">Template</div>
          <select class="pvh-ocr-select" data-ocr-template>
            <option value="sar">System Access Request</option>
          </select>
        </div>
        <div class="pvh-ocr-status" data-ocr-status>Capture a region or upload a screenshot.</div>
        <div>
          <div class="pvh-ocr-label">Transcript <span style="font-weight:500;text-transform:none">(yellow = low OCR confidence)</span></div>
          <div class="pvh-ocr-transcript" data-ocr-transcript contenteditable="true"></div>
        </div>
        <div>
          <div class="pvh-ocr-label">Checklist</div>
          <div class="pvh-ocr-checklist" data-ocr-checklist></div>
        </div>
        <div class="pvh-ocr-footer">
          <button type="button" class="secondary" data-ocr-insert-checklist>Insert checklist</button>
          <button type="button" class="primary" data-ocr-insert-text>Insert transcript</button>
        </div>
      </div>
    `;
    document.documentElement.appendChild(rootEl);
    wirePanel();
    renderChecklist(null);
    return rootEl;
  }

  function wirePanel() {
    rootEl.querySelector("[data-ocr-close]").addEventListener("click", close);
    rootEl
      .querySelector("[data-ocr-region]")
      .addEventListener("click", () => void startRegionCapture());
    rootEl.querySelector("[data-ocr-upload]").addEventListener("click", () => {
      rootEl.querySelector("[data-ocr-file]").click();
    });
    rootEl
      .querySelector("[data-ocr-file]")
      .addEventListener("change", onFileSelected);
    rootEl
      .querySelector("[data-ocr-insert-text]")
      .addEventListener("click", () => insertText(getTranscriptPlain()));
    rootEl
      .querySelector("[data-ocr-insert-checklist]")
      .addEventListener("click", () => {
        if (!lastChecklist) {
          setStatus("Run OCR first to build a checklist.");
          return;
        }
        insertText(Sar().formatChecklistText(lastChecklist));
      });
    rootEl
      .querySelector("[data-ocr-transcript]")
      .addEventListener("input", () => {
        // Re-run checklist on edited transcript (plain text).
        void refreshChecklistFromTranscript();
      });
  }

  function getTranscriptPlain() {
    const el = rootEl.querySelector("[data-ocr-transcript]");
    return (el?.innerText || "").replace(/\u00A0/g, " ").trim();
  }

  async function refreshChecklistFromTranscript() {
    const template = await loadSarTemplate();
    lastChecklist = Sar().runTemplate(template, getTranscriptPlain());
    renderChecklist(lastChecklist);
  }

  async function onFileSelected(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      await runOcr(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function insertText(text) {
    if (!text) {
      setStatus("Nothing to insert.");
      return;
    }
    const Expand = root.PvhSlashExpand;
    const el = insertTarget && Expand?.isEditable(insertTarget)
      ? insertTarget
      : Expand?.deepestEditable(document.activeElement);
    if (!el || !Expand) {
      // Fallback: copy
      navigator.clipboard?.writeText(text);
      setStatus("No editable field focused — copied to clipboard.");
      return;
    }
    Expand.insertAtCaret(el, text, 0);
    setStatus("Inserted.");
  }

  async function runOcr(imageSource) {
    await ensureLibsLoaded();
    await loadSarTemplate();
    setStatus("Recognizing text (on-device)…");
    try {
      lastResult = await Engine().recognize(imageSource, {
        threshold: sarTemplate?.confidenceThreshold || 70,
        onProgress: (m) => {
          if (m?.status === "recognizing text" && m.progress != null) {
            setStatus(`Recognizing… ${Math.round(m.progress * 100)}%`);
          }
        }
      });
      const transcript = rootEl.querySelector("[data-ocr-transcript]");
      transcript.innerHTML =
        lastResult.highlightedHtml ||
        escapeHtml(lastResult.text).replace(/\n/g, "<br>");
      lastChecklist = Sar().runTemplate(sarTemplate, lastResult.text);
      renderChecklist(lastChecklist);
      const low = lastResult.words.filter((w) => w.low).length;
      setStatus(
        `Done · ${lastResult.words.length} words · ${low} low-confidence · checklist ${lastChecklist.summary.filled}/${lastChecklist.summary.total}`
      );
    } catch (err) {
      console.error(err);
      setStatus(`OCR failed: ${err.message || err}`);
    }
  }

  function startRegionCapture() {
    setStatus("Drag to select a region. Esc to cancel.");
    rootEl.style.display = "none";

    const hint = document.createElement("div");
    hint.className = "pvh-ocr-overlay-hint";
    hint.textContent = "Drag to select · Esc to cancel";
    const overlay = document.createElement("div");
    overlay.className = "pvh-ocr-overlay";
    const rectEl = document.createElement("div");
    rectEl.className = "pvh-ocr-rect";
    rectEl.style.display = "none";

    let start = null;
    let current = null;

    function cleanup() {
      overlay.remove();
      hint.remove();
      rectEl.remove();
      document.removeEventListener("keydown", onKey, true);
      rootEl.style.display = "";
    }

    function onKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        cleanup();
        setStatus("Region capture cancelled.");
      }
    }

    function updateRect(a, b) {
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const w = Math.abs(a.x - b.x);
      const h = Math.abs(a.y - b.y);
      rectEl.style.display = "block";
      rectEl.style.left = `${x}px`;
      rectEl.style.top = `${y}px`;
      rectEl.style.width = `${w}px`;
      rectEl.style.height = `${h}px`;
      return { x, y, w, h };
    }

    overlay.addEventListener("mousedown", (e) => {
      e.preventDefault();
      start = { x: e.clientX, y: e.clientY };
      current = start;
      updateRect(start, current);
    });
    overlay.addEventListener("mousemove", (e) => {
      if (!start) return;
      current = { x: e.clientX, y: e.clientY };
      updateRect(start, current);
    });
    overlay.addEventListener("mouseup", async (e) => {
      if (!start) return;
      current = { x: e.clientX, y: e.clientY };
      const r = updateRect(start, current);
      cleanup();
      if (r.w < 4 || r.h < 4) {
        setStatus("Selection too small.");
        return;
      }
      setStatus("Capturing tab…");
      try {
        const dataUrl = await chrome.runtime.sendMessage({
          type: "pvh-capture-visible-tab"
        });
        if (!dataUrl?.ok) throw new Error(dataUrl?.error || "Capture failed");
        const cropped = await cropDataUrl(dataUrl.dataUrl, r);
        await runOcr(cropped);
      } catch (err) {
        console.error(err);
        setStatus(`Capture failed: ${err.message || err}`);
      }
    });

    document.addEventListener("keydown", onKey, true);
    document.documentElement.appendChild(overlay);
    document.documentElement.appendChild(rectEl);
    document.documentElement.appendChild(hint);
  }

  async function cropDataUrl(dataUrl, cssRect) {
    const dpr = window.devicePixelRatio || 1;
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = dataUrl;
    });
    const canvas = document.createElement("canvas");
    const w = Math.max(1, Math.round(cssRect.w * dpr));
    const h = Math.max(1, Math.round(cssRect.h * dpr));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(
      img,
      Math.round(cssRect.x * dpr),
      Math.round(cssRect.y * dpr),
      w,
      h,
      0,
      0,
      w,
      h
    );
    return canvas;
  }

  async function open(options = {}) {
    insertTarget = options.insertTarget || null;
    await ensureLibsLoaded();
    await loadSarTemplate();
    ensurePanel();
    rootEl.style.display = "";
    setStatus("Capture a region or upload a screenshot.");
  }

  function close() {
    if (rootEl) rootEl.style.display = "none";
  }

  root.PvhOcrPanel = { open, close };
})(typeof globalThis !== "undefined" ? globalThis : self);
