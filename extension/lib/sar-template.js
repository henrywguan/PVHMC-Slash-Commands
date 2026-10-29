/**
 * Template checklist extraction for OCR transcripts (no LLM / no compare mode).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PvhSarTemplate = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function () {
  function normalizeText(text) {
    return String(text || "")
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function lineList(text) {
    return normalizeText(text)
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  }

  function looksLikeEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || "").trim());
  }

  function valueAfterLabel(line, matchEndIndex) {
    let rest = line.slice(matchEndIndex).replace(/^[\s.:\-–—]+/, "").trim();
    return rest;
  }

  /**
   * Extract one field value from OCR plain text using label patterns.
   */
  function extractField(text, field) {
    const lines = lineList(text);
    const joined = lines.join("\n");

    for (const pattern of field.patterns || []) {
      const labelRe = new RegExp(pattern, "i");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const m = line.match(labelRe);
        if (!m) continue;
        const sameLine = valueAfterLabel(line, m.index + m[0].length);
        if (sameLine) {
          return {
            value: sameLine,
            source: "same-line",
            matchedLabel: m[0]
          };
        }
        // Next non-empty line as value (skip if it looks like another label)
        for (let j = i + 1; j < Math.min(i + (field.multiline ? 6 : 3), lines.length); j++) {
          const candidate = lines[j];
          if (!candidate) continue;
          const maybeLabel = /:\s*$/.test(candidate) || /^.+\s*:\s*.+$/.test(candidate);
          if (maybeLabel && candidate.length < 48 && !field.multiline) break;
          if (field.multiline) {
            const block = [];
            for (let k = j; k < lines.length; k++) {
              const L = lines[k];
              if (k > j && isLikelyNewLabel(L, field)) break;
              block.push(L);
            }
            if (block.length) {
              return {
                value: block.join("\n"),
                source: "block",
                matchedLabel: m[0]
              };
            }
          }
          return {
            value: candidate,
            source: "next-line",
            matchedLabel: m[0]
          };
        }
      }

      // Fallback: search in full text "Label: value"
      const inline = new RegExp(`(?:${pattern})\\s*[:：]\\s*(.+)`, "i");
      const im = joined.match(inline);
      if (im && im[1]) {
        return {
          value: im[1].split("\n")[0].trim(),
          source: "inline",
          matchedLabel: pattern
        };
      }
    }
    return { value: "", source: null, matchedLabel: null };
  }

  function isLikelyNewLabel(line, currentField) {
    if (!/[:：]/.test(line)) return false;
    const left = line.split(/[:：]/)[0].trim().toLowerCase();
    if (left.length > 40) return false;
    return true;
  }

  function evaluateField(field, extracted) {
    const value = (extracted.value || "").trim();
    const issues = [];
    let status = "ok";

    if (!value) {
      status = field.required ? "missing" : "empty";
      if (field.required) issues.push("Required field not found in OCR text.");
      else issues.push("Not found (optional).");
    } else if (field.validate === "email" && !looksLikeEmail(value)) {
      status = "warn";
      issues.push("Value does not look like an email address.");
    }

    return {
      id: field.id,
      label: field.label,
      required: !!field.required,
      value,
      status,
      issues,
      matchedLabel: extracted.matchedLabel,
      source: extracted.source
    };
  }

  function runTemplate(template, text) {
    const fields = (template.fields || []).map((field) =>
      evaluateField(field, extractField(text, field))
    );
    const missing = fields.filter((f) => f.status === "missing").length;
    const warnings = fields.filter((f) => f.status === "warn").length;
    const filled = fields.filter((f) => f.value).length;
    return {
      templateId: template.id,
      templateName: template.name,
      fields,
      summary: {
        filled,
        total: fields.length,
        missing,
        warnings
      }
    };
  }

  function formatChecklistText(result) {
    const lines = [
      `${result.templateName} checklist`,
      `Filled ${result.summary.filled}/${result.summary.total}` +
        (result.summary.missing ? ` · Missing ${result.summary.missing}` : "") +
        (result.summary.warnings ? ` · Warnings ${result.summary.warnings}` : ""),
      ""
    ];
    result.fields.forEach((f) => {
      const mark =
        f.status === "ok" ? "[x]" : f.status === "warn" ? "[!]" : "[ ]";
      lines.push(`${mark} ${f.label}: ${f.value || "—"}`);
      f.issues.forEach((issue) => {
        if (f.status !== "ok") lines.push(`    · ${issue}`);
      });
    });
    return lines.join("\n");
  }

  return {
    normalizeText,
    extractField,
    runTemplate,
    formatChecklistText,
    looksLikeEmail
  };
});
