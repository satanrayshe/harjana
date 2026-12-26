import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { numbersIn } from "@/lib/agent/tools";
import { redact } from "@/lib/privacy/redact";

// A third-party corpus with its authors' labels; see evals/public-sms/README.md.
interface Row {
  id: string;
  raw_sms: string;
  expected?: { transaction_amount_paise?: number | null; account_last4?: string | null; card_last4?: string | null; reference?: string | null };
}
const rows = (JSON.parse(readFileSync("evals/public-sms/indian-payment-sms.json", "utf8")) as { rows: Row[] }).rows;
const text = (r: Row) => r.raw_sms.replace(/\\n/g, "\n");

describe("against 172 public SMS we did not write", () => {
  test("the corpus is the version we documented", () => {
    expect(rows.length).toBe(172);
  });

  test("the amount reader finds the labelled transaction amount in every message that has one", () => {
    const labelled = rows.filter((r) => r.expected?.transaction_amount_paise != null);
    const missed = labelled.filter((r) => !numbersIn(redact(text(r)).text).some((n) => Math.round(n * 100) === r.expected!.transaction_amount_paise));
    expect(labelled.length).toBe(105);
    expect(missed.map((r) => r.id)).toEqual([]);
  });

  test("the redactor removes every labelled account number, card number and reference", () => {
    const leaked: string[] = [];
    let checked = 0;
    for (const r of rows) {
      const out = redact(text(r)).text;
      for (const secret of [r.expected?.account_last4, r.expected?.card_last4, r.expected?.reference]) {
        if (!secret) continue;
        checked += 1;
        if (out.includes(secret)) leaked.push(`${r.id}: ${secret}`);
      }
    }
    expect(checked).toBe(177);
    expect(leaked).toEqual([]);
  });
});
