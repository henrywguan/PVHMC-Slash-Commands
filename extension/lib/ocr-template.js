/**
 * OCR intake template: extract visible fields only, never invent values,
 * flag Missing / Review Required from OCR confidence.
 */
(function (root) {
  function normalizeText(text) {
    return String(text || "")
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  /**
   * Soften OCR junk without rewriting legitimate Hispanic ñ names.
   * Only strip ñ when it sits inside a known English token (Tint, etc.).
   */
  function repairConfusables(text) {
    return String(text || "")
      // Word/UI OCR often invents ñ inside plain English words (Tiñt → Tint).
      .replace(/\bTiñt\b/gi, "Tint")
      .replace(/\bMediñcal\b/gi, "Medical")
      // zero-width / soft hyphen junk from Word paste
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
      // fullwidth colon → ASCII
      .replace(/：/g, ":");
  }

  /**
   * Map common truncated / split intake labels back to canonical forms so
   * extractField patterns still hit ("Dat:" → "Date:", "Sp lty:" → "Specialty:").
   */
  function repairFuzzyLabels(text) {
    const labelFixes = [
      [/^Dat(?:e)?\s*:/i, "Date:"],
      [/^Nam\s*e?\s*:/i, "Name:"],
      [/^Em\s*ail\s*:/i, "Email:"],
      [/^E-?mail\s*:/i, "Email:"],
      [/^Org(?:ani[sz]ation)?\s*:/i, "Organization:"],
      [/^Name\s+of\s+Org(?:ani[sz]ation)?\s*:/i, "Name of Organization:"],
      [/^Off(?:ice)?\s*Phone\s*:/i, "Office Phone:"],
      [/^Ph(?:one)?\s*:/i, "Phone:"],
      [/^Cel\s*l?\s*:/i, "Cell:"],
      [/^Off(?:ice)?\s*Man(?:ager)?\s*:/i, "Office Manager:"],
      [/^Man(?:ager)?\s*:/i, "Manager:"],
      [/^(?:PVHMC\s+)?Spons(?:or)?\s*:/i, "PVHMC Sponsor:"],
      [/^Sp\s*lty\s*:/i, "Specialty:"],
      [/^Special\s*(?:ty|ity)\s*:/i, "Specialty:"],
      [/^Specialty\s*:/i, "Specialty:"]
    ];
    return String(text || "")
      .split("\n")
      .map((line) => {
        // Collapse OCR letter-splits inside the label half ("Sp lty:" / "Nam e:").
        let trimmed = String(line || "")
          .trim()
          .replace(/^([A-Za-z]{1,4})\s+([a-z]{1,6})\s*:/i, "$1$2:");
        if (!trimmed) return line;
        for (const [re, canon] of labelFixes) {
          if (re.test(trimmed)) {
            return trimmed.replace(re, `${canon} `).replace(/\s+/g, " ").trim();
          }
        }
        // Levenshtein-1 fuzzy match on the left of the first colon.
        const colon = trimmed.match(/^([^:]{2,32})\s*:\s*(.*)$/);
        if (!colon) return line;
        const left = colon[1].trim().toLowerCase().replace(/\s+/g, " ");
        const known = [
          ["date", "Date"],
          ["name", "Name"],
          ["email", "Email"],
          ["cell", "Cell"],
          ["phone", "Phone"],
          ["organization", "Organization"],
          ["organisation", "Organization"],
          ["specialty", "Specialty"],
          ["speciality", "Specialty"],
          ["sponsor", "Sponsor"],
          ["manager", "Manager"],
          ["office phone", "Office Phone"],
          ["office manager", "Office Manager"],
          ["name of organization", "Name of Organization"],
          ["pvhmc sponsor", "PVHMC Sponsor"]
        ];
        for (const [needle, canon] of known) {
          if (left === needle) return `${canon}: ${colon[2]}`.trim();
          if (levenshtein1(left, needle)) {
            return `${canon}: ${colon[2]}`.trim();
          }
        }
        return line;
      })
      .join("\n");
  }

  function levenshtein1(a, b) {
    if (a === b) return true;
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    if (la > lb) return levenshtein1(b, a);
    // la <= lb
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) {
        i++;
        j++;
        continue;
      }
      edits++;
      if (edits > 1) return false;
      if (la === lb) {
        i++;
        j++;
      } else {
        j++; // insertion in a / deletion in b
      }
    }
    if (j < lb || i < la) edits++;
    return edits <= 1;
  }

  /** Full prep before template extraction. */
  function normalizeOcrForExtract(text) {
    return normalizeText(repairFuzzyLabels(repairConfusables(text)));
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

  function matchSameLine(line, match) {
    const value = valueAfterLabel(line, match.index + match[0].length);
    if (!value) return null;
    return {
      value,
      source: "same-line",
      matchedLabel: match[0],
      lineText: line
    };
  }

  function matchFollowingLines(lines, startIndex, field, matchedLabel) {
    const maxLook = Math.min(
      startIndex + (field.multiline ? 6 : 3),
      lines.length
    );
    for (let j = startIndex + 1; j < maxLook; j++) {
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
            matchedLabel,
            lineText: block.join(" ")
          };
        }
      }
      return {
        value: candidate,
        source: "next-line",
        matchedLabel,
        lineText: candidate
      };
    }
    return null;
  }

  function matchInlineJoined(joined, pattern) {
    const inline = new RegExp(`(?:${pattern})\\s*[:：]\\s*(.+)`, "i");
    const im = joined.match(inline);
    if (!im?.[1]) return null;
    const value = im[1].split("\n")[0].trim();
    return {
      value,
      source: "inline",
      matchedLabel: pattern,
      lineText: value
    };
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

        const sameLine = matchSameLine(line, m);
        if (sameLine) return sameLine;

        const following = matchFollowingLines(lines, i, field, m[0]);
        if (following) return following;
      }

      const inline = matchInlineJoined(joined, pattern);
      if (inline) return inline;
    }
    return { value: "", source: null, matchedLabel: null, lineText: "" };
  }

  /** Map OCR word confidences onto an extracted value (exact text only). */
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
    const value = (extracted.value || "").trim();
    const issues = [];
    const discrepancy = [];
    let status = "ok";
    let flag = null;
    const conf = confidenceForValue(value, words, thresholds);

    function mark(nextStatus, nextFlag, discMsg, issueMsg) {
      if (nextStatus === "missing" || status !== "missing") status = nextStatus;
      flag = flag || nextFlag;
      if (discMsg) discrepancy.push(discMsg);
      if (issueMsg) issues.push(issueMsg);
    }

    if (!value) {
      mark(
        "missing",
        "Missing",
        `${field.label}: Missing from image`,
        "Not Found"
      );
    } else {
      if (field.validate === "email" && !looksLikeEmail(value)) {
        mark(
          "warn",
          "Review Required",
          `${field.label}: Review Required (value does not look like an email)`,
          "Does not look like an email address."
        );
      } else if (field.validate === "phone" && !looksLikePhone(value)) {
        mark(
          "warn",
          "Review Required",
          `${field.label}: Review Required (value does not look like a phone number)`,
          "Does not look like a phone number."
        );
      }

      if (conf.level === "Low") {
        mark(
          "warn",
          "Review Required",
          `${field.label}: Review Required (low OCR confidence${
            conf.score != null ? ` ~${Math.round(conf.score)}%` : ""
          })`,
          "Low-confidence OCR result — verify against the image."
        );
      } else if (conf.level === "Medium" && !flag) {
        mark(
          "warn",
          "Uncertain",
          `${field.label}: Uncertain (medium OCR confidence — spot-check recommended)`,
          "Medium OCR confidence — spot-check recommended."
        );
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
    const prepared = normalizeOcrForExtract(text);

    const fields = (template.fields || []).map((field) =>
      evaluateField(field, extractField(prepared, field), words, thresholds)
    );

    const detected = fields.filter((f) => f.rawValue);
    const missing = fields.filter((f) => f.status === "missing").length;
    const warnings = detected.filter((f) => f.status === "warn").length;
    const filled = detected.length;
    const discrepancyLines = [];
    detected.forEach((f) => {
      (f.discrepancy || []).forEach((d) => discrepancyLines.push(`- ${d}`));
    });

    const result = {
      templateId: template.id,
      templateName: template.name,
      rules: template.rules || [],
      fields,
      detectedFields: detected,
      summary: {
        filled,
        total: fields.length,
        missing,
        warnings,
        hasDetected: filled > 0,
        hasDiscrepancies: discrepancyLines.length > 0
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

  /** Only fields with an extracted value — never pad with Not Found rows. */
  function detectedFields(result) {
    return result.detectedFields || result.fields.filter((f) => f.rawValue);
  }

  function formatStructured(result) {
    return detectedFields(result)
      .map((f) => `${f.label}: ${f.rawValue || f.value}`)
      .join("\n");
  }

  function formatNormalized(result) {
    return detectedFields(result)
      .map((f) => `${f.label}: ${f.rawValue || f.value}`)
      .join(" | ");
  }

  function formatDiscrepancies(result) {
    const lines = [];
    detectedFields(result).forEach((f) => {
      (f.discrepancy || []).forEach((d) => lines.push(`- ${d}`));
    });
    if (!lines.length) return "";
    return `Discrepancies:\n${lines.join("\n")}`;
  }

  function formatConfidence(result) {
    const found = detectedFields(result);
    if (!found.length) return "";
    const lines = found.map((f) => `- ${f.label}: ${f.confidence}`);
    return `Confidence Summary:\n${lines.join("\n")}`;
  }

  function formatFullReport(result) {
    if (!detectedFields(result).length) return "";
    const parts = [result.templateName, "", formatStructured(result)];
    const normalized = formatNormalized(result);
    if (normalized) parts.push("", normalized);
    const discrepancies = formatDiscrepancies(result);
    if (discrepancies) parts.push("", discrepancies);
    const confidence = formatConfidence(result);
    if (confidence) parts.push("", confidence);
    return parts.join("\n");
  }

  root.PvhOcrTemplate = {
    normalizeText,
    normalizeOcrForExtract,
    repairConfusables,
    repairFuzzyLabels,
    extractField,
    runTemplate,
    formatStructured,
    formatNormalized,
    formatDiscrepancies,
    formatConfidence,
    formatFullReport,
    looksLikeEmail,
    looksLikePhone
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
