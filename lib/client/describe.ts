import type { CaseRecord } from "@/lib/agent/types";
import type { Step } from "./run";
import { inr as inrNumber, prettyDate } from "@/lib/format";
import { RULES, type RuleId } from "@/lib/rules/table";

const inr = (n: unknown) => inrNumber(Number(n));
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? prettyDate(v).replace(/ \d{4}$/, "") : "?");
const system = (v: unknown) => RULES[v as RuleId]?.system ?? String(v);
const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : "");

/** What the code worked out for a case, in one sentence. Null when no claim was computed. */
export function caseSentence(c: CaseRecord): string | null {
  const r = c.result;
  if (!r) return null;
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  const T = prettyDate(r.txnDate);
  const due = prettyDate(r.deadline);
  if (r.daysLate > 0 && r.reversalDate) return `Debited ${T} and due back by ${due}. It came back on ${prettyDate(r.reversalDate)}, ${days(r.daysLate)} late: ${inrNumber(r.rupees)}.`;
  if (r.daysLate > 0) return `Debited ${T} and due back by ${due}. No return in these messages as of ${prettyDate(r.asOf)}: ${days(r.daysLate)} late so far, ${inrNumber(r.rupees)}.`;
  if (r.reversalDate) return `Debited ${T} and back on ${prettyDate(r.reversalDate)}, within the ${due} deadline. Nothing is owed.`;
  return `Debited ${T}. The bank has until ${due} to return it, so nothing is owed yet.`;
}

export interface StepLine {
  /** What the agent did, as a verb phrase. */
  action: string;
  detail: string;
}

/** One plain sentence per tool call, built from the real arguments and result. */
export function describeStep(s: Step): StepLine {
  const a = s.args;
  const r = s.result;
  if (!s.ok) {
    const what = s.tool === "finish" ? "Tried to finish; the check refused" : s.tool === "record_case" ? "Tried to record a claim; the check refused" : `${s.tool} refused`;
    return { action: what, detail: String(r.error ?? "") };
  }
  switch (s.tool) {
    case "lookup_rule":
      return { action: "Looked up the rule", detail: `${r.system}: back within T+${r.tat_days} days, then ₹${r.rupees_per_day_late} a day (Table 1, row ${r.table_row})` };
    case "compute_claim":
      return {
        action: "Counted the days",
        detail: `${system(a.payment_type)}, debited ${date(a.txn_date)}, due back ${date(r.deadline)}, ${a.reversal_date ? `returned ${date(a.reversal_date)}` : "not returned"}: ${r.days_late} late, ${inr(r.rupees)}`,
      };
    case "record_case": {
      const kind = String(a.kind).replace(/_/g, " ");
      const verdict = r.verdict === "owed" ? `owed ${inr(r.rupees)}` : r.verdict === "not_owed" ? "returned on time, nothing owed" : r.verdict === "not_yet" ? "still inside the deadline" : r.verdict === "needs_evidence" ? "needs a fact from you" : `refused (${kind})`;
      return { action: `Recorded ${r.recorded}`, detail: `${inr(a.amount)} from ${list(a.debit_ids)}${list(a.reversal_ids) ? `, returned in ${list(a.reversal_ids)}` : ""}: ${verdict}` };
    }
    case "ask_user":
      return r.no_need_to_ask ? { action: "Wanted to ask; the check said no need", detail: String(r.why ?? "") } : { action: "Stopped to ask you", detail: "One fact is missing from the messages and it changes the amount. The run waits for your answer." };
    case "finish":
      return { action: "Finished", detail: `Every message is in a case or set aside with a reason (${r.cases} ${r.cases === 1 ? "case" : "cases"})` };
    default:
      return { action: s.tool, detail: "" };
  }
}
