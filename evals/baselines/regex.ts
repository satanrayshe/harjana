// Baseline (b): no model. A careful regex pipeline over the same redacted
// messages, using the same rule table and the same date maths as the agent.
// It is written to be a fair attempt, not a straw man: it pairs by reference
// number when one exists and reads day-first dates.
import type { Msg } from "@/lib/agent/types";
import { numbersIn } from "@/lib/agent/tools";
import { computeClaim } from "@/lib/rules/compute";
import { datesIn } from "@/lib/rules/dates";
import type { RuleId } from "@/lib/rules/table";
import type { Claim } from "../score";

const FAILED = /fail|declin|not dispensed|not credited|timed out|could not be completed|not confirmed|not generated|did not credit/i;
const DEBIT = /debited|withdrawn|spent|paid|\bdr\b|wdl|debit:/i;
const CREDIT = /credited|reversal|reversed|refund|added back|\brev\b|credit:|return/i;
const REVERSAL = /revers|\brev\b|return|added back/i;

function rail(text: string): RuleId | null {
  if (/\batm\b/i.test(text)) return "atm";
  if (/\bimps\b/i.test(text)) return "imps";
  if (/\bpos\b/i.test(text)) return "card_pos";
  if (/wallet/i.test(text)) return "wallet_onus";
  if (/\bupi\b|\[VPA_\d+\]/i.test(text)) return /\[NAME_\d+\]/.test(text) ? "upi_p2p" : "upi_merchant";
  if (/\bcard\b/i.test(text)) return "card_online";
  return null;
}
const ref = (text: string) => text.match(/\[REF_\d+\]/)?.[0] ?? null;
const amount = (text: string) => numbersIn(text.replace(/\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/g, " ")).find((n) => n >= 1) ?? null;

export function regexBaseline(messages: Msg[], asOf: string): Claim[] {
  const rows = messages.map((m) => ({ id: m.id, text: m.text, ref: ref(m.text), amount: amount(m.text), date: datesIn(m.text, asOf)[0] ?? null }));
  const failedRefs = new Set(rows.filter((r) => FAILED.test(r.text) && r.ref).map((r) => r.ref));
  const used = new Set<string>();
  const claims: Claim[] = [];
  for (const d of rows) {
    if (!DEBIT.test(d.text) || !d.amount || !d.date) continue;
    const isCredit = CREDIT.test(d.text) && !/debited|withdrawn|spent|wdl/i.test(d.text);
    if (isCredit) continue;
    const failed = FAILED.test(d.text) || (d.ref !== null && failedRefs.has(d.ref));
    if (!failed) continue;
    const type = rail(d.text);
    if (!type) continue;
    const credits = rows.filter((c) => c.id !== d.id && !used.has(c.id) && CREDIT.test(c.text) && !/debited|withdrawn/i.test(c.text) && c.amount === d.amount && c.date && c.date >= d.date!);
    const rev = (d.ref && credits.find((c) => c.ref === d.ref)) || credits.find((c) => REVERSAL.test(c.text)) || credits[0] || null;
    if (rev) used.add(rev.id);
    try {
      const r = computeClaim({ txnDate: d.date, ruleId: type, reversalDate: rev?.date ?? null, asOf });
      if (r.rupees > 0) claims.push({ debitIds: [d.id], reversalIds: rev ? [rev.id] : [], rupees: r.rupees });
    } catch {
      /* unusable dates: no claim */
    }
  }
  return claims;
}
