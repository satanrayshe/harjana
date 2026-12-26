import { FRAMEWORK_START, RULES, type RuleId } from "./table";

const DAY_MS = 86_400_000;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True only for yyyy-mm-dd strings that name a day that exists. */
export function isRealDate(s: string): boolean {
  const m = ISO.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function toDayNumber(s: string, label: string): number {
  if (!isRealDate(s)) throw new Error(`${label} "${s}" is not a real calendar date in yyyy-mm-dd form.`);
  return Math.round(Date.parse(`${s}T00:00:00Z`) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  return new Date((toDayNumber(date, "date") + days) * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return toDayNumber(to, "date") - toDayNumber(from, "date");
}

export type ClaimStatus =
  | "reversed_on_time"
  | "reversed_late"
  | "not_reversed_within_window"
  | "not_reversed_overdue";

export interface ClaimInput {
  /** T: the calendar date of the transaction. */
  txnDate: string;
  ruleId: RuleId;
  /** R: the date the money came back, or null if it has not. */
  reversalDate: string | null;
  /** The day the count is taken on (today, for a live run). */
  asOf: string;
}

export interface ClaimResult {
  ruleId: RuleId;
  tatDays: number;
  txnDate: string;
  reversalDate: string | null;
  asOf: string;
  /** Last day on which a reversal is still on time: T + tatDays. */
  deadline: string;
  status: ClaimStatus;
  daysLate: number;
  rupees: number;
  /** True while the money is still out and the count grows by Rs 100 a day. */
  running: boolean;
}

/**
 * Days are calendar days: the Directions define T as "the calendar date" and
 * do not mention working days. A reversal on the deadline day is on time.
 */
export function computeClaim(input: ClaimInput): ClaimResult {
  const rule = RULES[input.ruleId];
  if (!rule) throw new Error(`Unknown payment type "${input.ruleId}".`);
  const t = toDayNumber(input.txnDate, "Transaction date");
  const asOf = toDayNumber(input.asOf, "As-of date");
  if (input.txnDate < FRAMEWORK_START) {
    throw new Error("The compensation framework took effect on 15 October 2019; this transaction is older.");
  }
  if (t > asOf) throw new Error(`Transaction date ${input.txnDate} is after the as-of date ${input.asOf}.`);

  const deadlineDay = t + rule.tatDays;
  const deadline = addDays(input.txnDate, rule.tatDays);
  const base = {
    ruleId: input.ruleId,
    tatDays: rule.tatDays,
    txnDate: input.txnDate,
    reversalDate: input.reversalDate,
    asOf: input.asOf,
    deadline,
  };

  if (input.reversalDate !== null) {
    const rDay = toDayNumber(input.reversalDate, "Reversal date");
    if (rDay < t) throw new Error(`Reversal date ${input.reversalDate} is before the transaction date ${input.txnDate}.`);
    if (rDay > asOf) throw new Error(`Reversal date ${input.reversalDate} is after the as-of date ${input.asOf}. Money cannot have come back in the future; check the year.`);
    const daysLate = Math.max(0, rDay - deadlineDay);
    return {
      ...base,
      status: daysLate > 0 ? "reversed_late" : "reversed_on_time",
      daysLate,
      rupees: daysLate * rule.perDayRupees,
      running: false,
    };
  }

  const daysLate = Math.max(0, asOf - deadlineDay);
  return {
    ...base,
    status: daysLate > 0 ? "not_reversed_overdue" : "not_reversed_within_window",
    daysLate,
    rupees: daysLate * rule.perDayRupees,
    running: daysLate > 0,
  };
}
