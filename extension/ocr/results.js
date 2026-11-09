/**
 * Standalone OCR results window — works on New Tab / chrome:// pages
 * where content scripts cannot run.
 */
(() => {
  const Engine = globalThis.PvhOcrEngine;
  const Tpl = globalThis.PvhOcrTemplate;
  const ClipboardImage = globalThis.PvhClipboardImage;

  const statusEl = document.getElementById("ocr-status");
  const resultsEl = document.getElementById("ocr-results");
  const transcriptEl = document.getElementById("ocr-transcript");
  const fieldsEl = document.getElementById("ocr-fields");
  const discEl = document.getElementById("ocr-discrepancies");
  const normEl = document.getElementById("ocr-normalized");
  const confEl = document.getElementById("ocr-confidence");
  const fileEl = document.getElementById("ocr-file");

  let template = null;
  let lastResult = null;
  let lastChecklist = null;
  let copyResetTimer = null;

  function setStatus(msg) {
    statusEl.textContent = msg || "";
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function loadTemplate() {
    if (template) return template;
    const res = await chrome.runtime.sendMessage({ type: "pvh-ocr-template" });
    if (!res?.ok || !res.template) {
      throw new Error(res?.error || "Failed to load OCR template");
    }
    template = res.template;
    return template;
  }

  function getTranscriptPlain() {
    return (transcriptEl.innerText || "").replace(/\u00A0/g, " ").trim();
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
      return;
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
    } catch (err) {
      console.error(err);
      setStatus("Copy failed — check clipboard permissions.");
    }
  }

  function setSection(name, visible) {
    resultsEl
      .querySelectorAll(`[data-ocr-section="${name}"]`)
      .forEach((el) => {
        el.hidden = !visible;
      });
  }

  function hasReportContent(value) {
    const t = String(value || "").trim();
    return !!t && t !== "—" && t !== "-";
  }

  async function loadOcrSettings() {
    try {
      const data = await chrome.storage.local.get("settings");
      const s = data?.settings || {};
      const eng = document.getElementById("ocr-engine");
      const prof = document.getElementById("ocr-profile");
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

  async function saveOcrSettings() {
    const eng = document.getElementById("ocr-engine")?.value || "auto";
    const prof = document.getElementById("ocr-profile")?.value || "auto";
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
    if (!result) {
      resultsEl.hidden = true;
      setSection("fields", false);
      setSection("discrepancies", false);
      setSection("normalized", false);
      setSection("confidence", false);
      setSection("report-actions", false);
      fieldsEl.textContent = "";
      discEl.textContent = "";
      normEl.textContent = "";
      confEl.textContent = "";
      return;
    }

    resultsEl.hidden = false;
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
    setSection("report-actions", hasDetected);

    if (!hasDetected) {
      fieldsEl.textContent = "";
      discEl.textContent = "";
      normEl.textContent = "";
      confEl.textContent = "";
      return;
    }

    fieldsEl.innerHTML = detected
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

    discEl.textContent = discrepancies;
    normEl.textContent = normalized;
    confEl.textContent = confidence;
  }

  async function refreshFromTranscript() {
    const tpl = await loadTemplate();
    lastChecklist = Tpl.runTemplate(tpl, getTranscriptPlain(), {
      words: lastResult?.words || []
    });
    renderReports(lastChecklist);
  }

  async function runOcr(imageSource) {
    if (!Engine || !Tpl) {
      setStatus("OCR libraries failed to load.");
      return;
    }
    await loadTemplate();
    setStatus("Preparing image…");
    try {
      lastResult = await Engine.recognize(imageSource, {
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
      transcriptEl.innerHTML =
        lastResult.highlightedHtml ||
        escapeHtml(lastResult.text).replace(/\n/g, "<br>");

      lastChecklist = Tpl.runTemplate(template, lastResult.text, {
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
      resultsEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch (err) {
      console.error(err);
      setStatus(`OCR failed: ${err.message || err}`);
    }
  }

  async function runClipboardOcr() {
    setStatus("Reading clipboard…");
    try {
      const dataUrl = await ClipboardImage.readClipboardImageAsDataUrl();
      await runOcr(dataUrl);
    } catch (err) {
      console.error(err);
      setStatus(err?.message || "Clipboard read failed.");
    }
  }

  document.getElementById("ocr-upload").addEventListener("click", () => {
    fileEl.click();
  });
  document.getElementById("ocr-clipboard").addEventListener("click", () => {
    void runClipboardOcr();
  });
  document.getElementById("ocr-engine")?.addEventListener("change", () => {
    void saveOcrSettings();
  });
  document.getElementById("ocr-profile")?.addEventListener("change", () => {
    void saveOcrSettings();
  });

  fileEl.addEventListener("change", async () => {
    const file = fileEl.files?.[0];
    fileEl.value = "";
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      await runOcr(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  document.querySelectorAll("[data-ocr-copy]").forEach((btn) => {
    btn.addEventListener("click", () => {
      void copyText(sectionText(btn.getAttribute("data-ocr-copy")), btn);
    });
  });

  transcriptEl.addEventListener("input", () => void refreshFromTranscript());

  document.addEventListener("paste", (e) => {
    if (e.target?.closest?.("#ocr-transcript")) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (!item.type.startsWith("image/")) continue;
      e.preventDefault();
      const file = item.getAsFile();
      if (!file) return;
      const url = URL.createObjectURL(file);
      void runOcr(url).finally(() => URL.revokeObjectURL(url));
      return;
    }
  });

  async function bootFromQuery() {
    const params = new URLSearchParams(location.search);
    const key = params.get("key");
    if (!key) return;
    try {
      if (!chrome.storage?.session) {
        setStatus(
          "Could not load the parked screenshot. Use From clipboard or upload again."
        );
        history.replaceState({}, "", location.pathname);
        return;
      }
      const bag = await chrome.storage.session.get(key);
      const dataUrl = bag[key];
      await chrome.storage.session.remove(key).catch(() => {});
      // Drop the key from the URL so refresh doesn't re-read an empty slot.
      history.replaceState({}, "", location.pathname);
      if (!dataUrl) {
        setStatus("Image expired — use From clipboard or upload again.");
        return;
      }
      await runOcr(dataUrl);
    } catch (err) {
      console.error(err);
      setStatus(err?.message || "Could not load the screenshot.");
    }
  }

  /**
   * Hold a port open for the service worker. When this results window closes,
   * the port disconnects and background.js shuts down the OCR engine host.
   * Reconnect if the SW restarts while we are still open.
   */
  let resultsUnloading = false;
  let resultsPort = null;

  function markResultsUnloading() {
    if (resultsUnloading) return;
    resultsUnloading = true;
    // Explicit close signal as a backup if port disconnect is delayed.
    try {
      chrome.runtime.sendMessage(
        { type: "pvh-ocr-ui-closed", source: "results" },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch {
      /* ignore */
    }
    try {
      resultsPort?.disconnect();
    } catch {
      /* ignore */
    }
    resultsPort = null;
  }

  window.addEventListener("pagehide", markResultsUnloading);
  window.addEventListener("beforeunload", markResultsUnloading);

  function holdResultsPort() {
    if (resultsUnloading) return;
    let port;
    try {
      port = chrome.runtime.connect({ name: "pvh-ocr-results" });
      resultsPort = port;
    } catch {
      setTimeout(holdResultsPort, 500);
      return;
    }
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (resultsPort === port) resultsPort = null;
      if (resultsUnloading) return;
      setTimeout(holdResultsPort, 250);
    });
  }

  holdResultsPort();
  renderReports(null);
  void loadOcrSettings();
  void bootFromQuery();
})();
