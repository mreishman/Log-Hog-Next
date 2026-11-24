export interface ParsedLine { ts: string | null; text: string }

// "11/23/2026 12:00:00" / "2026-11-23T12:00:00Z ..." / "2026-11-23 12:00:00,123 ..." / "[23/Nov/2026:12:00:00 +0000] ..."
const ISO = /^\s*\[?(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\]?[ :-]*/;
const CLF = /^\s*\[?(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})(?: [+-]\d{4})?\]?[ :-]*/;
const US = /^\s*\[?(\d{1,2})\/(\d{1,2})\/(\d{4})[ T,]+(\d{2}):(\d{2}):(\d{2})(?:[.,]\d+)?\]?[ :-]*/; // 11/23/2026 09:44:09
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Formats a legacy date template such as "MM/|DD/|YYYY |hh:|mm:|ss" ('|' only separates blocks).
 * Tokens: YYYY MM DD hh mm ss.
 */
export function formatDate(template: string, p: { Y: string; M: string; D: string; h: string; m: string; s: string }): string {
  return template.replace(/\|/g, "").replace(/YYYY|MM|DD|hh|mm|ss/g, (t) => ({ YYYY: p.Y, MM: p.M, DD: p.D, hh: p.h, mm: p.m, ss: p.s })[t as "YYYY"]);
}

export function parseLine(line: string, template: string, enabled: boolean): ParsedLine {
  if (!enabled) return { ts: null, text: line };
  let m = ISO.exec(line);
  if (m) return { ts: formatDate(template, { Y: m[1]!, M: m[2]!, D: m[3]!, h: m[4]!, m: m[5]!, s: m[6]! }), text: line.slice(m[0].length) };
  m = US.exec(line);
  if (m) return { ts: formatDate(template, { Y: m[3]!, M: m[1]!.padStart(2, "0"), D: m[2]!.padStart(2, "0"), h: m[4]!, m: m[5]!, s: m[6]! }), text: line.slice(m[0].length) };
  m = CLF.exec(line);
  if (m) {
    const mi = MONTHS.indexOf(m[2]!.toLowerCase());
    if (mi >= 0) return { ts: formatDate(template, { Y: m[3]!, M: String(mi + 1).padStart(2, "0"), D: m[1]!, h: m[4]!, m: m[5]!, s: m[6]! }), text: line.slice(m[0].length) };
  }
  return { ts: null, text: line };
}
