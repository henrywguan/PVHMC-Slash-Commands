/**
 * OCR intake template: extract visible fields only, never invent values,
 * flag Missing / Review Required from OCR confidence (Copilot-like checklist).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PvhSarTemplate = api;
  root.PvhOcrTemplate = api;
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

  function looksLikePhone(v) {
    const digits = String(v || "").replace(/\D/g, "");
    return digits.length >= 10 && digits.length <= 15;
  }

  function valueAfterLabel(line, matchEndIndex) {
    return line.slice(matchEndIndex).replace(/^[\s.:\-–—]+/, "").trim();
  }

  function isLikelyNewLabel(line) {
    if (!/[:：]/.test(line)) return false;
    const left = line.split(/[:：]/)[0].trim();
    return left.length > 0 && left.length < 40;
  }

  function extractField(text, field) {
    const lines = lineList(text);
    const joined = lines.join("\n");

    for (const pattern of field.patterns || []) {
      const labelRe = new RegExp(pattern, "i");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const m = line.match(labelRe);
        if (!m) continue;

        // Prefer "Label: value" on the same line.
        const sameLine = valueAfterLabel(line, m.index + m[0].length);
        if (sameLine) {
          return {
            value: sameLine,
            source: "same-line",
            matchedLabel: m[0],
            lineText: line
          };
        }

        for (
          let j = i + 1;
          j < Math.min(i + (field.multiline ? 6 : 3), lines.length);
          j++
        ) {
          const candidate = lines[j];
          if (!candidate) continue;
          if (
            isLikelyNewLabel(candidate) &&
            candidate.length < 48 &&
            !field.multiline
          ) {
            break;
          }
          if (field.multiline) {
            const block = [];
            for (let k = j; k < lines.length; k++) {
              const L = lines[k];
              if (k > j && isLikelyNewLabel(L)) break;
              block.push(L);
            }
            if (block.length) {
              return {
                value: block.join("\n"),
                source: "block",
                matchedLabel: m[0],
                lineText: block.join(" ")
              };
            }
          }
          return {
            value: candidate,
            source: "next-line",
            matchedLabel: m[0],
            lineText: candidate
          };
        }
      }

      const inline = new RegExp(`(?:${pattern})\\s*[:：]\\s*(.+)`, "i");
      const im = joined.match(inline);
      if (im && im[1]) {
        const value = im[1].split("\n")[0].trim();
        return {
          value,
          source: "inline",
          matchedLabel: pattern,
          lineText: value
        };
      }
    }
    return { value: "", source: null, matchedLabel: null, lineText: "" };
  }

  /**
   * Map OCR word confidences onto an extracted value (exact text only — no guessing).
   */
  function confidenceForValue(value, words, thresholds) {
    const highAt = thresholds.high ?? 85;
    const midAt = thresholds.mid ?? 70;
    if (!value) {
      return { level: "n/a", score: null, wordCount: 0, lowWordCount: 0 };
    }

    const tokens = String(value)
      .split(/\s+/)
      .map((t) => t.replace(/^[^\w@.+-]+|[^\w@.+-]+$/g, "").toLowerCase())
      .filter((t) => t.length > 0);

    if (!tokens.length || !Array.isArray(words) || !words.length) {
      return { level: "Medium", score: null, wordCount: 0, lowWordCount: 0 };
    }

    const matched = [];
    tokens.forEach((tok) => {
      const hit = words.find(
        (w) =>
          String(w.text || "")
            .replace(/^[^\w@.+-]+|[^\w@.+-]+$/g, "")
            .toLowerCase() === tok
      );
      if (hit) matched.push(Number(hit.confidence) || 0);
    });

    if (!matched.length) {
      return { level: "Medium", score: null, wordCount: 0, lowWordCount: 0 };
    }

    const score =
      matched.reduce((a, b) => a + b, 0) / Math.max(1, matched.length);
    const lowWordCount = matched.filter((c) => c < midAt).length;
    let level = "High";
    if (score < midAt || lowWordCount > 0) level = "Low";
    else if (score < highAt) level = "Medium";
    return { level, score, wordCount: matched.length, lowWordCount };
  }

  function evaluateField(field, extracted, words, thresholds) {
    const value = (extracted.value || "").trim(); // never invent
    const issues = [];
    const discrepancy = [];
    let status = "ok";
    let flag = null;

    const conf = confidenceForValue(value, words, thresholds);

    if (!value) {
      status = "missing";
      flag = "Missing";
      discrepancy.push(`${field.label}: Missing from image`);
      issues.push("Not Found");
    } else {
      if (field.validate === "email" && !looksLikeEmail(value)) {
        status = "warn";
        flag = "Review Required";
        discrepancy.push(
          `${field.label}: Review Required (value does not look like an email)`
        );
        issues.push("Does not look like an email address.");
      } else if (field.validate === "phone" && !looksLikePhone(value)) {
        status = "warn";
        flag = "Review Required";
        discrepancy.push(
          `${field.label}: Review Required (value does not look like a phone number)`
        );
        issues.push("Does not look like a phone number.");
      }

      if (conf.level === "Low") {
        status = status === "missing" ? status : "warn";
        flag = flag || "Review Required";
        discrepancy.push(
          `${field.label}: Review Required (low OCR confidence${
            conf.score != null ? ` ~${Math.round(conf.score)}%` : ""
          })`
        );
        issues.push("Low-confidence OCR result — verify against the image.");
      } else if (conf.level === "Medium" && !flag) {
        // Soft uncertainty without inventing alternate readings.
        flag = "Uncertain";
        if (status === "ok") status = "warn";
        discrepancy.push(
          `${field.label}: Uncertain (medium OCR confidence — spot-check recommended)`
        );
        issues.push("Medium OCR confidence — spot-check recommended.");
      }
    }

    return {
      id: field.id,
      label: field.label,
      required: !!field.required,
      value: value || "Not Found",
      rawValue: value,
      status,
      flag: flag || (value ? "OK" : "Missing"),
      confidence: conf.level,
      confidenceScore: conf.score,
      issues,
      discrepancy,
      matchedLabel: extracted.matchedLabel,
      source: extracted.source
    };
  }

  function runTemplate(template, text, options = {}) {
    const words = options.words || [];
    const thresholds = {
      mid: template.confidenceThreshold ?? 70,
      high: template.highConfidenceThreshold ?? 85
    };

    const fields = (template.fields || []).map((field) =>
      evaluateField(field, extractField(text, field), words, thresholds)
    );

    const missing = fields.filter((f) => f.status === "missing").length;
    const warnings = fields.filter((f) => f.status === "warn").length;
    const filled = fields.filter((f) => f.rawValue).length;

    const result = {
      templateId: template.id,
      templateName: template.name,
      rules: template.rules || [],
      fields,
      summary: {
        filled,
        total: fields.length,
        missing,
        warnings
      }
    };
    result.reports = {
      structured: formatStructured(result),
      normalized: formatNormalized(result),
      discrepancies: formatDiscrepancies(result),
      confidence: formatConfidence(result),
      full: formatFullReport(result)
    };
    return result;
  }

  function formatStructured(result) {
    return result.fields.map((f) => `${f.label}: ${f.value}`).join("\n");
  }

  function formatNormalized(result) {
    return result.fields.map((f) => `${f.label}: ${f.value}`).join(" | ");
  }

  function formatDiscrepancies(result) {
    const lines = [];
    result.fields.forEach((f) => {
      (f.discrepancy || []).forEach((d) => lines.push(`- ${d}`));
    });
    if (!lines.length) return "Discrepancies:\n- None";
    return `Discrepancies:\n${lines.join("\n")}`;
  }

  function formatConfidence(result) {
    const lines = result.fields.map((f) => `- ${f.label}: ${f.confidence}`);
    return `Confidence Summary:\n${lines.join("\n")}`;
  }

  function formatFullReport(result) {
    return [
      result.templateName,
      "",
      formatStructured(result),
      "",
      formatNormalized(result),
      "",
      formatDiscrepancies(result),
      "",
      formatConfidence(result)
    ].join("\n");
  }

  /** @deprecated use formatFullReport / reports.full */
  function formatChecklistText(result) {
    return result.reports?.full || formatFullReport(result);
  }

  return {
    normalizeText,
    extractField,
    runTemplate,
    formatStructured,
    formatNormalized,
    formatDiscrepancies,
    formatConfidence,
    formatFullReport,
    formatChecklistText,
    looksLikeEmail,
    looksLikePhone
  };
});
