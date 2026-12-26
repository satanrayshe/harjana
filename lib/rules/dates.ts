import { stripTokens } from "@/lib/privacy/redact";
import { isRealDate } from "./compute";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
const iso = (y: number, m: number, d: number): string | null => {
  const s = `${y}-${pad(m)}-${pad(d)}`;
  return isRealDate(s) ? s : null;
};

/** For a date written without a year: the latest year that keeps it on or before the run date. */
function inferYear(m: number, d: number, asOf: string): string | null {
  const y = Number(asOf.slice(0, 4));
  for (const candidate of [y, y - 1]) {
    const s = iso(candidate, m, d);
    if (s && s <= asOf) return s;
  }
  return null;
}

const PATTERN = new RegExp(
  [
    String.raw`(?<![\d.,])(\d{4})-(\d{2})-(\d{2})(?![\d])`, // 1-3: yyyy-mm-dd
    String.raw`(?<![\d.,:])(\d{1,2})([-/.])(\d{1,2})\5(\d{4}|\d{2})(?![\d:])`, // 4-7: dd-mm-yy(yy)
    String.raw`(?<![\d.,:])(\d{1,2})[-\s]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:[-\s,]*(\d{4}|\d{2})(?![\d:.,]))?`, // 8-10: dd Mon [yy]
  ].join("|"),
  "gi",
);

/**
 * Every calendar date written in a message, as yyyy-mm-dd, in order of
 * appearance. Indian bank dates are day-first; month-first is tried only when
 * day-first is impossible (12-25-26).
 */
export function datesIn(text: string, asOf: string): string[] {
  const clean = stripTokens(text);
  const out: string[] = [];
  for (const m of clean.matchAll(PATTERN)) {
    let d: string | null = null;
    if (m[1]) d = iso(Number(m[1]), Number(m[2]), Number(m[3]));
    else if (m[4]) {
      const [a, b, y] = [Number(m[4]), Number(m[6]), fullYear(m[7])];
      d = iso(y, b, a) ?? iso(y, a, b);
    } else if (m[8]) {
      const month = MONTHS.indexOf(m[9].toLowerCase()) + 1;
      d = m[10] ? iso(fullYear(m[10]), month, Number(m[8])) : inferYear(month, Number(m[8]), asOf);
    }
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}
