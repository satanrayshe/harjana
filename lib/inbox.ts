import type { Msg } from "@/lib/agent/types";
import { redact, type TokenMap } from "@/lib/privacy/redact";

const number = (texts: string[]): Msg[] => texts.map((text, i) => ({ id: `m${i + 1}`, text }));

/** Pasted SMS: blank lines separate messages if there are any, otherwise each line is one. */
export function splitMessages(paste: string): Msg[] {
  const text = paste.replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  const blocks = /\n\s*\n/.test(text) ? text.split(/\n\s*\n+/) : text.split("\n");
  return number(blocks.map((b) => b.replace(/\s+/g, " ").trim()).filter(Boolean));
}

function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.replace(/\s+/g, " ").trim())).filter((r) => r.some(Boolean));
}

/** A statement export: one message per row, "Column: value" for each filled cell. */
export function parseCsv(text: string): Msg[] {
  const rows = csvRows(text);
  if (rows.length === 0) return [];
  const hasHeader = rows[0].every((c) => !/\d{2}/.test(c));
  const header = hasHeader ? rows[0] : [];
  const body = hasHeader ? rows.slice(1) : rows;
  return number(
    body.map((r) =>
      r
        .map((c, i) => (c ? (header[i] ? `${header[i]}: ${c}` : c) : ""))
        .filter(Boolean)
        .join(" | "),
    ),
  );
}

export interface Prepared {
  messages: Msg[];
  map: TokenMap;
  counts: ReturnType<typeof redact>["counts"];
}

/** Redact first, then split: the one path from raw text to what is sent. */
export function prepareInbox(raw: string, kind: "sms" | "csv" = "sms"): Prepared {
  const r = redact(raw);
  return { messages: kind === "csv" ? parseCsv(r.text) : splitMessages(r.text), map: r.map, counts: r.counts };
}
