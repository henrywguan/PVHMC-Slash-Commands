/**
 * In-page OCR panel — Copilot-like intake workflow (no API, no compare mode):
 * transcript + confidence highlights, structured fields, discrepancies,
 * normalized one-liner, confidence summary.
 */
(function (root) {
  const Engine = () => root.PvhOcrEngine;
  const Tpl = () => root.PvhSarTemplate || root.PvhOcrTemplate;

  let rootEl = null;
  let lastResult = null;
  let lastChecklist = null;
  let template = null;
  let insertTarget = null;

  function ensureLibsLoaded() {
    if (!Engine() || !Tpl()) {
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

  async function loadTemplate() {
    if (template) return template;
    const url = chrome.runtime.getURL("data/templates/intake.json");
    const res = await fetch(url);
    template = await res.json();
    return template;
  }

  function setStatus(msg) {
    const el = rootEl?.querySelector("[data-ocr-status]");
    if (el) el.textContent = msg || "";
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderReports(result) {
    const fieldsBox = rootEl.querySelector("[data-ocr-fields]");
    const discBox = rootEl.querySelector("[data-ocr-discrepancies]");
    const normBox = rootEl.querySelector("[data-ocr-normalized]");
    const confBox = rootEl.querySelector("[data-ocr-confidence]");

    if (!result) {
      fieldsBox.textContent = "Run OCR to extract fields.";
      discBox.textContent = "—";
      normBox.textContent = "—";
      confBox.textContent = "—";
      return;
    }

    fieldsBox.innerHTML = result.fields
      .map((f) => {
        const cls =
          f.status === "missing"
            ? "missing"
            : f.status === "warn"
              ? "warn"
              : "ok";
        return `<div class="pvh-ocr-check-item ${cls}">
          <span class="mark">${
            f.status === "ok" ? "✓" : f.status === "warn" ? "!" : "×"
          }</span>
          <div>
            <div><strong>${escapeHtml(f.label)}</strong>: ${escapeHtml(
          f.value
        )}</div>
            <div class="meta">${escapeHtml(f.flag)} · Confidence: ${escapeHtml(
          f.confidence
        )}</div>
          </div>
        </div>`;
      })
      .join("");

    discBox.textContent = result.reports.discrepancies;
    normBox.textContent = result.reports.normalized;
    confBox.textContent = result.reports.confidence;
  }

  function ensurePanel() {
    loadCssOnce();
    if (rootEl) return rootEl;
    rootEl = document.createElement("div");
    rootEl.className = "pvh-ocr-root";
    rootEl.setAttribute("data-pvh-slash", "ocr-panel");
    rootEl.innerHTML = `
      <div class="pvh-ocr-head">
        <strong>OCR · Intake checklist</strong>
        <button type="button" data-ocr-close title="Close">×</button>
      </div>
      <div class="pvh-ocr-body">
        <div class="pvh-ocr-actions">
          <button type="button" class="primary" data-ocr-region>Select region</button>
          <button type="button" class="secondary" data-ocr-upload>Upload image</button>
        </div>
        <input type="file" accept="image/*" data-ocr-file hidden />
        <div class="pvh-ocr-status" data-ocr-status>Capture a region or upload a screenshot. One image at a time.</div>
        <div>
          <div class="pvh-ocr-label">Transcript <span class="pvh-ocr-sub">(yellow = low OCR confidence — do not invent fixes)</span></div>
          <div class="pvh-ocr-transcript" data-ocr-transcript contenteditable="true"></div>
        </div>
        <div>
          <div class="pvh-ocr-label">Structured fields</div>
          <div class="pvh-ocr-checklist" data-ocr-fields></div>
        </div>
        <div>
          <div class="pvh-ocr-label">Discrepancies</div>
          <pre class="pvh-ocr-pre" data-ocr-discrepancies>—</pre>
        </div>
        <div>
          <div class="pvh-ocr-label">Normalized (one line)</div>
          <pre class="pvh-ocr-pre" data-ocr-normalized>—</pre>
        </div>
        <div>
          <div class="pvh-ocr-label">Confidence summary</div>
          <pre class="pvh-ocr-pre" data-ocr-confidence>—</pre>
        </div>
        <div class="pvh-ocr-footer pvh-ocr-footer-3">
          <button type="button" class="secondary" data-ocr-insert-transcript>Insert transcript</button>
          <button type="button" class="secondary" data-ocr-insert-structured>Insert fields</button>
          <button type="button" class="primary" data-ocr-insert-full>Insert full report</button>
        </div>
      </div>
    `;
    document.documentElement.appendChild(rootEl);
    wirePanel();
    renderReports(null);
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
      .querySelector("[data-ocr-insert-transcript]")
      .addEventListener("click", () => insertText(getTranscriptPlain()));
    rootEl
      .querySelector("[data-ocr-insert-structured]")
      .addEventListener("click", () => {
        if (!lastChecklist) return setStatus("Run OCR first.");
        insertText(
          [
            lastChecklist.reports.structured,
            "",
            lastChecklist.reports.discrepancies,
            "",
            lastChecklist.reports.confidence
          ].join("\n")
        );
      });
    rootEl
      .querySelector("[data-ocr-insert-full]")
      .addEventListener("click", () => {
        if (!lastChecklist) return setStatus("Run OCR first.");
        insertText(lastChecklist.reports.full);
      });
    rootEl
      .querySelector("[data-ocr-transcript]")
      .addEventListener("input", () => void refreshFromTranscript());
  }

  function getTranscriptPlain() {
    const el = rootEl.querySelector("[data-ocr-transcript]");
    return (el?.innerText || "").replace(/\u00A0/g, " ").trim();
  }

  async function refreshFromTranscript() {
    const tpl = await loadTemplate();
    lastChecklist = Tpl().runTemplate(tpl, getTranscriptPlain(), {
      words: lastResult?.words || []
    });
    renderReports(lastChecklist);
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
    const el =
      insertTarget && Expand?.isEditable(insertTarget)
        ? insertTarget
        : Expand?.deepestEditable(document.activeElement);
    if (!el || !Expand) {
      navigator.clipboard?.writeText(text);
      setStatus("No editable field focused — copied to clipboard.");
      return;
    }
    Expand.insertAtCaret(el, text, 0);
    setStatus("Inserted.");
  }

  async function runOcr(imageSource) {
    await ensureLibsLoaded();
    await loadTemplate();
    setStatus("Recognizing text (on-device)…");
    try {
      lastResult = await Engine().recognize(imageSource, {
        threshold: template?.confidenceThreshold || 70,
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

      // Extract only from OCR text — never invent fields.
      lastChecklist = Tpl().runTemplate(template, lastResult.text, {
        words: lastResult.words
      });
      renderReports(lastChecklist);

      const low = lastResult.words.filter((w) => w.low).length;
      setStatus(
        `Done · ${lastResult.words.length} words · ${low} low-confidence · ${lastChecklist.summary.missing} missing · ${lastChecklist.summary.warnings} review`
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
    hint.textContent = "Drag to select · Esc to cancel · Crop to relevant section";
    const overlay = document.createElement("div");
    overlay.className = "pvh-ocr-overlay";
    const rectEl = document.createElement("div");
    rectEl.className = "pvh-ocr-rect";
    rectEl.style.display = "none";

    let start = null;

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
      updateRect(start, start);
    });
    overlay.addEventListener("mousemove", (e) => {
      if (!start) return;
      updateRect(start, { x: e.clientX, y: e.clientY });
    });
    overlay.addEventListener("mouseup", async (e) => {
      if (!start) return;
      const r = updateRect(start, { x: e.clientX, y: e.clientY });
      cleanup();
      if (r.w < 4 || r.h < 4) {
        setStatus("Selection too small — crop the relevant section and retry.");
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
    await loadTemplate();
    ensurePanel();
    rootEl.style.display = "";
    setStatus("Capture a region or upload a screenshot. One image at a time.");
  }

  function close() {
    if (rootEl) rootEl.style.display = "none";
  }

  root.PvhOcrPanel = { open, close };
})(typeof globalThis !== "undefined" ? globalThis : self);
