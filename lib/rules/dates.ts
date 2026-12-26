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

// A month is the three-letter form or the full word, and nothing longer: "declined" and "may be" are not dates.
const MONTH = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])`;
// A year may be followed by a full stop or comma that ends the sentence, but not by more of a number.
const YEAR_END = String.raw`(?![\d:]|[.,]\d)`;
const PATTERN = new RegExp(
  [
    String.raw`(?<![\d.,])(\d{4})-(\d{2})-(\d{2})(?![\d])`, // 1-3: yyyy-mm-dd
    String.raw`(?<![\d.,:])(\d{1,2})([-/.])(\d{1,2})\5(\d{4}|\d{2})${YEAR_END}`, // 4-7: dd-mm-yy(yy)
    String.raw`(?<![\d.,:]|(?:rs\.?|inr|₹)\s{0,2})(\d{1,2})(?:st|nd|rd|th)?[-\s]?${MONTH}(?:[-\s,]*(\d{4}|\d{2})${YEAR_END})?`, // 8-10: dd Mon [yy]
    String.raw`(?<![a-z])${MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?(?!\d)(?:,?\s+(\d{4})${YEAR_END})?`, // 11-13: Mon dd[, yyyy]
  ].join("|"),
  "gi",
);
const monthNumber = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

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
      const month = monthNumber(m[9]);
      d = m[10] ? iso(fullYear(m[10]), month, Number(m[8])) : inferYear(month, Number(m[8]), asOf);
    } else if (m[11]) {
      const month = monthNumber(m[11]);
      d = m[13] ? iso(Number(m[13]), month, Number(m[12])) : inferYear(month, Number(m[12]), asOf);
    }
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}
