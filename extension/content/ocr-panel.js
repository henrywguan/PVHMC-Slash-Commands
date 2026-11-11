/**
 * In-page OCR — capture/upload, then a results modal with transcript,
 * discrepancies, and copy/insert actions for the full report or sections.
 */
(function (root) {
  const Engine = () => root.PvhOcrEngine;
  const Tpl = () => root.PvhOcrTemplate;

  let rootEl = null;
  let lastResult = null;
  let lastChecklist = null;
  let template = null;
  let insertTarget = null;
  let copyResetTimer = null;

  function ensureLibsLoaded() {
    if (!Engine() || !Tpl()) {
      return Promise.reject(
        new Error("OCR libraries missing from content script world")
      );
    }
    return Promise.resolve();
  }

  async function loadTemplate() {
    if (template) return template;
    // Service worker fetch avoids page CSP blocking extension URLs.
    const res = await chrome.runtime.sendMessage({ type: "pvh-ocr-template" });
    if (!res?.ok || !res.template) {
      throw new Error(res?.error || "Failed to load OCR template");
    }
    template = res.template;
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

  function sectionText(key) {
    if (!lastChecklist && key !== "transcript") return "";
    switch (key) {
      case "transcript":
        return getTranscriptPlain();
      case "fields":
        return lastChecklist?.reports?.structured || "";
      case "discrepancies":
        return lastChecklist?.reports?.discrepancies || "";
      case "normalized":
        return lastChecklist?.reports?.normalized || "";
      case "confidence":
        return lastChecklist?.reports?.confidence || "";
      case "full":
        return lastChecklist?.reports?.full || "";
      default:
        return "";
    }
  }

  async function copyText(text, button) {
    const value = String(text || "").trim();
    if (!value) {
      setStatus("Nothing to copy yet — run OCR first.");
      return false;
    }
    try {
      await navigator.clipboard.writeText(value);
      if (button) {
        const prev = button.textContent;
        button.textContent = "Copied";
        button.classList.add("is-copied");
        clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          button.textContent = prev;
          button.classList.remove("is-copied");
        }, 1400);
      }
      setStatus("Copied to clipboard.");
      return true;
    } catch (err) {
      console.error(err);
      setStatus("Copy failed — check clipboard permissions.");
      return false;
    }
  }

  function setSection(name, visible) {
    rootEl.querySelectorAll(`[data-ocr-section="${name}"]`).forEach((el) => {
      el.hidden = !visible;
    });
  }

  function hasReportContent(value) {
    const t = String(value || "").trim();
    return !!t && t !== "—" && t !== "-";
  }

  async function loadOcrSettingsIntoPanel() {
    try {
      const data = await chrome.storage.local.get("settings");
      const s = data?.settings || {};
      const eng = rootEl.querySelector("[data-ocr-engine]");
      const prof = rootEl.querySelector("[data-ocr-profile]");
      if (eng) {
        const v = s.ocrEngine || "auto";
        eng.value = ["auto", "ppocr", "tesseract", "trocr"].includes(v)
          ? v
          : "auto";
      }
      if (prof) {
        const v = s.ocrProfile || "auto";
        prof.value =
          v === "document" || v === "handwriting" ? v : "auto";
      }
    } catch (err) {
      console.warn("[PVHMC OCR] settings load failed", err);
    }
  }

  async function saveOcrSettingsFromPanel() {
    const eng = rootEl.querySelector("[data-ocr-engine]")?.value || "auto";
    const prof = rootEl.querySelector("[data-ocr-profile]")?.value || "auto";
    try {
      const data = await chrome.storage.local.get("settings");
      const prev = data?.settings || {};
      await chrome.storage.local.set({
        settings: {
          ...prev,
          ocrEngine: eng,
          ocrProfile: prof
        }
      });
      setStatus("OCR settings saved — applies on the next snip.");
    } catch (err) {
      console.warn("[PVHMC OCR] settings save failed", err);
      setStatus("Could not save OCR settings.");
    }
  }

  function renderReports(result) {
    const fieldsBox = rootEl.querySelector("[data-ocr-fields]");
    const discBox = rootEl.querySelector("[data-ocr-discrepancies]");
    const normBox = rootEl.querySelector("[data-ocr-normalized]");
    const confBox = rootEl.querySelector("[data-ocr-confidence]");
    const results = rootEl.querySelector("[data-ocr-results]");

    if (!result) {
      results.hidden = true;
      setSection("fields", false);
      setSection("discrepancies", false);
      setSection("normalized", false);
      setSection("confidence", false);
      setSection("intake-actions", false);
      fieldsBox.textContent = "";
      discBox.textContent = "";
      normBox.textContent = "";
      confBox.textContent = "";
      return;
    }

    results.hidden = false;
    const detected =
      result.detectedFields || result.fields.filter((f) => f.rawValue);
    const hasDetected = detected.length > 0;
    const structured = result.reports?.structured || "";
    const discrepancies = result.reports?.discrepancies || "";
    const normalized = result.reports?.normalized || "";
    const confidence = result.reports?.confidence || "";

    setSection("fields", hasDetected && hasReportContent(structured));
    setSection("normalized", hasDetected && hasReportContent(normalized));
    setSection("confidence", hasDetected && hasReportContent(confidence));
    setSection(
      "discrepancies",
      hasDetected && hasReportContent(discrepancies)
    );
    setSection("intake-actions", hasDetected);

    if (!hasDetected) {
      fieldsBox.textContent = "";
      discBox.textContent = "";
      normBox.textContent = "";
      confBox.textContent = "";
      return;
    }

    fieldsBox.innerHTML = detected
      .map((f) => {
        const cls = f.status === "warn" ? "warn" : "ok";
        return `<div class="pvh-ocr-check-item ${cls}">
          <span class="mark">${f.status === "ok" ? "✓" : "!"}</span>
          <div>
            <div><strong>${escapeHtml(f.label)}</strong>: ${escapeHtml(
          f.rawValue || f.value
        )}</div>
            <div class="meta">${escapeHtml(f.flag)} · Confidence: ${escapeHtml(
          f.confidence
        )}</div>
          </div>
        </div>`;
      })
      .join("");

    discBox.textContent = discrepancies;
    normBox.textContent = normalized;
    confBox.textContent = confidence;
  }

  function ensurePanel() {
    if (rootEl) return rootEl;
    rootEl = document.createElement("div");
    rootEl.className = "pvh-ocr-modal-root";
    rootEl.setAttribute("data-pvh-slash", "ocr-panel");
    rootEl.hidden = true;
    rootEl.innerHTML = `
      <div class="pvh-ocr-backdrop" data-ocr-backdrop></div>
      <div class="pvh-ocr-dialog" role="dialog" aria-modal="true" aria-labelledby="pvh-ocr-title">
        <div class="pvh-ocr-head">
          <strong id="pvh-ocr-title">OCR results</strong>
          <button type="button" data-ocr-close title="Close">×</button>
        </div>
        <div class="pvh-ocr-body">
          <div class="pvh-ocr-actions">
            <button type="button" class="primary" data-ocr-region>Select region</button>
            <button type="button" class="secondary" data-ocr-upload>Upload image</button>
            <button type="button" class="secondary" data-ocr-clipboard>From clipboard</button>
          </div>
          <div class="pvh-ocr-settings" data-ocr-settings>
            <label>
              OCR engine
              <select data-ocr-engine>
                <option value="auto">Auto — PP-OCR → Tesseract → TrOCR</option>
                <option value="ppocr">PP-OCR only</option>
                <option value="tesseract">Tesseract only</option>
                <option value="trocr">TrOCR handwriting</option>
              </select>
            </label>
            <label>
              Preprocess profile
              <select data-ocr-profile>
                <option value="auto">Auto — document, HW retry if weak</option>
                <option value="document">Document / printed UI</option>
                <option value="handwriting">Handwriting</option>
              </select>
            </label>
          </div>
          <input type="file" accept="image/*" data-ocr-file hidden />
          <div class="pvh-ocr-status" data-ocr-status>Snip with Win+Shift+S, then From clipboard — or select / upload.</div>

          <div class="pvh-ocr-results" data-ocr-results hidden>
            <section class="pvh-ocr-section">
              <div class="pvh-ocr-section-head">
                <div class="pvh-ocr-label">Transcript <span class="pvh-ocr-sub">(yellow = low confidence)</span></div>
                <button type="button" class="pvh-ocr-copy" data-ocr-copy="transcript">Copy</button>
              </div>
              <div class="pvh-ocr-transcript" data-ocr-transcript contenteditable="true"></div>
            </section>

            <section class="pvh-ocr-section" data-ocr-section="fields" hidden>
              <div class="pvh-ocr-section-head">
                <div class="pvh-ocr-label">Structured fields</div>
                <button type="button" class="pvh-ocr-copy" data-ocr-copy="fields">Copy</button>
              </div>
              <div class="pvh-ocr-checklist" data-ocr-fields></div>
            </section>

            <section class="pvh-ocr-section" data-ocr-section="discrepancies" hidden>
              <div class="pvh-ocr-section-head">
                <div class="pvh-ocr-label">Discrepancies</div>
                <button type="button" class="pvh-ocr-copy" data-ocr-copy="discrepancies">Copy</button>
              </div>
              <pre class="pvh-ocr-pre" data-ocr-discrepancies></pre>
            </section>

            <section class="pvh-ocr-section" data-ocr-section="normalized" hidden>
              <div class="pvh-ocr-section-head">
                <div class="pvh-ocr-label">Normalized (one line)</div>
                <button type="button" class="pvh-ocr-copy" data-ocr-copy="normalized">Copy</button>
              </div>
              <pre class="pvh-ocr-pre" data-ocr-normalized></pre>
            </section>

            <section class="pvh-ocr-section" data-ocr-section="confidence" hidden>
              <div class="pvh-ocr-section-head">
                <div class="pvh-ocr-label">Confidence summary</div>
                <button type="button" class="pvh-ocr-copy" data-ocr-copy="confidence">Copy</button>
              </div>
              <pre class="pvh-ocr-pre" data-ocr-confidence></pre>
            </section>

            <div class="pvh-ocr-footer">
              <button type="button" class="secondary" data-ocr-insert-transcript>Insert transcript</button>
              <button type="button" class="secondary" data-ocr-copy="full" data-ocr-section="intake-actions" hidden>Copy full report</button>
              <button type="button" class="secondary" data-ocr-insert-structured data-ocr-section="intake-actions" hidden>Insert fields</button>
              <button type="button" class="primary" data-ocr-insert-full data-ocr-section="intake-actions" hidden>Insert full report</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.documentElement.appendChild(rootEl);
    wirePanel();
    renderReports(null);
    return rootEl;
  }

  function onModalKey(e) {
    if (rootEl?.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  function wirePanel() {
    rootEl.querySelector("[data-ocr-close]").addEventListener("click", close);
    rootEl.querySelector("[data-ocr-backdrop]").addEventListener("click", close);
    document.addEventListener("keydown", onModalKey, true);
    rootEl
      .querySelector("[data-ocr-region]")
      .addEventListener("click", () => void startRegionCapture());
    rootEl.querySelector("[data-ocr-upload]").addEventListener("click", () => {
      rootEl.querySelector("[data-ocr-file]").click();
    });
    rootEl
      .querySelector("[data-ocr-clipboard]")
      .addEventListener("click", () => void runClipboardOcr());
    rootEl
      .querySelector("[data-ocr-file]")
      .addEventListener("change", onFileSelected);
    rootEl.addEventListener("paste", onPanelPaste);

    rootEl.querySelectorAll("[data-ocr-copy]").forEach((btn) => {
      btn.addEventListener("click", () => {
        void copyText(sectionText(btn.getAttribute("data-ocr-copy")), btn);
      });
    });

    rootEl
      .querySelector("[data-ocr-insert-transcript]")
      .addEventListener("click", () => insertText(getTranscriptPlain()));
    rootEl
      .querySelector("[data-ocr-insert-structured]")
      .addEventListener("click", () => {
        if (!lastChecklist?.summary?.hasDetected) {
          return setStatus("No structured fields detected.");
        }
        insertText(
          [
            lastChecklist.reports.structured,
            lastChecklist.reports.discrepancies,
            lastChecklist.reports.confidence
          ]
            .filter(Boolean)
            .join("\n\n")
        );
      });
    rootEl
      .querySelector("[data-ocr-insert-full]")
      .addEventListener("click", () => {
        if (!lastChecklist?.summary?.hasDetected) {
          return setStatus("No structured fields detected.");
        }
        insertText(lastChecklist.reports.full);
      });
    rootEl
      .querySelector("[data-ocr-transcript]")
      .addEventListener("input", () => void refreshFromTranscript());
    rootEl
      .querySelector("[data-ocr-engine]")
      ?.addEventListener("change", () => void saveOcrSettingsFromPanel());
    rootEl
      .querySelector("[data-ocr-profile]")
      ?.addEventListener("change", () => void saveOcrSettingsFromPanel());
    void loadOcrSettingsIntoPanel();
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

  async function runClipboardOcr() {
    const api = root.PvhClipboardImage;
    if (!api?.readClipboardImageAsDataUrl) {
      setStatus("Clipboard helper missing — reload the tab and try again.");
      return;
    }
    setStatus("Reading clipboard…");
    try {
      const dataUrl = await api.readClipboardImageAsDataUrl();
      await runOcr(dataUrl);
    } catch (err) {
      console.error(err);
      setStatus(err?.message || "Clipboard read failed.");
    }
  }

  function onPanelPaste(e) {
    if (rootEl?.hidden) return;
    // Don't steal paste while editing the transcript.
    if (e.target?.closest?.("[data-ocr-transcript]")) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (!item.type.startsWith("image/")) continue;
      e.preventDefault();
      e.stopPropagation();
      const file = item.getAsFile();
      if (!file) return;
      const url = URL.createObjectURL(file);
      void runOcr(url).finally(() => URL.revokeObjectURL(url));
      return;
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
      void copyText(text);
      setStatus("No editable field focused — copied to clipboard.");
      return;
    }
    Expand.insertAtCaret(el, text, 0);
    setStatus("Inserted into the page.");
  }

  async function runOcr(imageSource) {
    await ensureLibsLoaded();
    await loadTemplate();
    ensurePanel();
    rootEl.hidden = false;
    setStatus("Preparing image…");
    try {
      lastResult = await Engine().recognize(imageSource, {
        threshold: template?.confidenceThreshold || 70,
        onProgress: (m) => {
          const status = m?.status || "";
          if (status === "preparing image") {
            setStatus("Preparing image…");
          } else if (status === "starting OCR") {
            setStatus("Starting OCR engine…");
          } else if (status === "loading OCR model") {
            setStatus("Loading OCR language model…");
          } else if (status === "recognizing text") {
            if (m.progress != null && m.progress > 0 && m.progress < 1) {
              setStatus(`Recognizing… ${Math.round(m.progress * 100)}%`);
            } else {
              setStatus("Recognizing text (on-device)…");
            }
          }
        }
      });
      const transcript = rootEl.querySelector("[data-ocr-transcript]");
      transcript.innerHTML =
        lastResult.highlightedHtml ||
        escapeHtml(lastResult.text).replace(/\n/g, "<br>");

      lastChecklist = Tpl().runTemplate(template, lastResult.text, {
        words: lastResult.words
      });
      renderReports(lastChecklist);

      const low = lastResult.words.filter((w) => w.low).length;
      const filled = lastChecklist.summary.filled || 0;
      setStatus(
        filled
          ? `Done · ${lastResult.words.length} words · ${low} low-confidence · ${filled} field${filled === 1 ? "" : "s"} · ${lastChecklist.summary.warnings} review`
          : `Done · ${lastResult.words.length} words · ${low} low-confidence · transcript only`
      );

      // Focus the results modal so users can copy sections immediately.
      rootEl.querySelector(".pvh-ocr-dialog")?.focus?.();
      rootEl
        .querySelector("[data-ocr-results]")
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch (err) {
      console.error(err);
      setStatus(`OCR failed: ${err.message || err}`);
    }
  }

  function startRegionCapture() {
    ensurePanel();
    setStatus("Drag to select a region. Esc to cancel.");
    // Hide the results modal for the whole select→capture cycle. Showing it
    // again before captureVisibleTab paints "Normalized (one line)" / Copy
    // into the screenshot at the same viewport coords the user just selected.
    rootEl.hidden = true;

    const hint = document.createElement("div");
    hint.className = "pvh-ocr-overlay-hint";
    hint.textContent = "Drag to select · Esc to cancel · Crop to relevant section";
    const overlay = document.createElement("div");
    overlay.className = "pvh-ocr-overlay";
    const rectEl = document.createElement("div");
    rectEl.className = "pvh-ocr-rect";
    rectEl.style.display = "none";

    let start = null;
    let capturing = false;

    function removeSelectors() {
      overlay.remove();
      hint.remove();
      rectEl.remove();
      document.removeEventListener("keydown", onKey, true);
    }

    function showPanel() {
      if (rootEl) rootEl.hidden = false;
    }

    function onKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (capturing) return;
        removeSelectors();
        showPanel();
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

    function nextPaint() {
      return new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      });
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
      if (!start || capturing) return;
      const r = updateRect(start, { x: e.clientX, y: e.clientY });
      start = null;
      removeSelectors();
      if (r.w < 4 || r.h < 4) {
        showPanel();
        setStatus("Selection too small — crop the relevant section and retry.");
        return;
      }
      capturing = true;
      setStatus("Capturing tab…");
      try {
        // Two frames so the modal + drag chrome are fully gone before snapshot.
        rootEl.hidden = true;
        await nextPaint();
        const dataUrl = await chrome.runtime.sendMessage({
          type: "pvh-capture-visible-tab"
        });
        if (!dataUrl?.ok) throw new Error(dataUrl?.error || "Capture failed");
        const cropped = await cropDataUrl(dataUrl.dataUrl, r);
        showPanel();
        await runOcr(cropped);
      } catch (err) {
        console.error(err);
        showPanel();
        setStatus(`Capture failed: ${err.message || err}`);
      } finally {
        capturing = false;
      }
    });

    document.addEventListener("keydown", onKey, true);
    document.documentElement.appendChild(overlay);
    document.documentElement.appendChild(rectEl);
    document.documentElement.appendChild(hint);
  }

  /**
   * Crop using the captured bitmap’s size vs the viewport — more reliable than
   * devicePixelRatio alone when the tab is zoomed.
   */
  async function cropDataUrl(dataUrl, cssRect) {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = dataUrl;
    });
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const scaleX = img.naturalWidth / vw;
    const scaleY = img.naturalHeight / vh;
    const sx = Math.max(0, Math.round(cssRect.x * scaleX));
    const sy = Math.max(0, Math.round(cssRect.y * scaleY));
    const sw = Math.max(
      1,
      Math.min(img.naturalWidth - sx, Math.round(cssRect.w * scaleX))
    );
    const sh = Math.max(
      1,
      Math.min(img.naturalHeight - sy, Math.round(cssRect.h * scaleY))
    );
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return canvas;
  }

  let panelHoldActive = false;

  function notifyOcrUi(type) {
    try {
      chrome.runtime.sendMessage({ type }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      /* ignore */
    }
  }

  function holdOcrUi() {
    if (panelHoldActive) return;
    panelHoldActive = true;
    notifyOcrUi("pvh-ocr-ui-opened");
  }

  function releaseOcrUi() {
    if (!panelHoldActive) return;
    panelHoldActive = false;
    notifyOcrUi("pvh-ocr-ui-closed");
  }

  async function open(options = {}) {
    insertTarget = options.insertTarget || null;
    await ensureLibsLoaded();
    await loadTemplate();
    ensurePanel();
    await loadOcrSettingsIntoPanel();
    rootEl.hidden = false;
    holdOcrUi();
    setStatus(
      "Win+Shift+S → From clipboard, or select a region / upload. Ctrl+V pastes too."
    );

    if (options.imageSource) {
      await runOcr(options.imageSource);
      return;
    }
    if (options.fromClipboard) {
      await runClipboardOcr();
      return;
    }
    if (options.startRegion) {
      void startRegionCapture();
    }
  }

  function close() {
    if (rootEl) rootEl.hidden = true;
    // Signal background to shut down the engine once no OCR UI remains.
    releaseOcrUi();
  }

  root.PvhOcrPanel = { open, close };
})(typeof globalThis !== "undefined" ? globalThis : self);
