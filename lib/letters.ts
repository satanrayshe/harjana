// Letters are assembled by code from validated cases. The model writes none of
// the amounts, dates or citations here. Text still carries privacy tokens; the
// browser puts the real values back with restore() before showing it.

import type { CaseRecord, Msg } from "@/lib/agent/types";
import { prettyDate, rupees } from "@/lib/format";
import { addDays } from "@/lib/rules/compute";
import { citationFor, RULES, SUO_MOTO_QUOTE } from "@/lib/rules/table";

export interface Profile {
  name: string;
  /** The day the complaint goes to the bank, yyyy-mm-dd. */
  complaintDate: string;
}

export interface BankGroup {
  bank: string;
  cases: CaseRecord[];
  total: number;
  /** Principal the bank has still not returned. */
  outstanding: number;
  running: boolean;
}

export const UNKNOWN_BANK = "[your bank's name]";

/** Bank alerts usually open with the sender: "SBI: ...", "HDFC Bank: ...". */
function senderBank(text: string): string | null {
  return /^\s*((?:[A-Z]{2,10}|[A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+)?)(?: Bank)?)\s*:/.exec(text)?.[1] ?? null;
}

/** Cases with money owed, grouped by the bank that owes it, largest first. */
export function owedByBank(cases: CaseRecord[], messages: Msg[] = []): BankGroup[] {
  const byId = new Map(messages.map((m) => [m.id, m.text]));
  const groups = new Map<string, BankGroup>();
  for (const c of cases) {
    if (c.verdict !== "owed" || !c.result) continue;
    const bank = c.bank ?? c.debitIds.map((id) => senderBank(byId.get(id) ?? "")).find(Boolean) ?? UNKNOWN_BANK;
    const g = groups.get(bank.toLowerCase()) ?? { bank, cases: [], total: 0, outstanding: 0, running: false };
    g.cases.push(c);
    g.total += c.rupees;
    if (c.result.running) {
      g.outstanding += c.amount;
      g.running = true;
    }
    groups.set(bank.toLowerCase(), g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, cases: [...g.cases].sort((a, b) => (a.txnDate! < b.txnDate! ? -1 : 1)) }))
    .sort((a, b) => b.total - a.total);
}

const quoteOf = (ids: string[], byId: Map<string, string>): string[] =>
  ids.map((id) => `"${(byId.get(id) ?? "").replace(/\s+/g, " ").trim().slice(0, 260)}"`);

export function bankComplaint(group: BankGroup, messages: Msg[], asOf: string, profile: Profile): string {
  const byId = new Map(messages.map((m) => [m.id, m.text]));
  const name = profile.name.trim() || "[your name]";
  const n = group.cases.length;
  const lines: string[] = [];

  lines.push(
    "To",
    "The Principal Nodal Officer / Grievance Redressal Officer",
    group.bank,
    "",
    `Date: ${prettyDate(profile.complaintDate)}`,
    "",
    `Subject: Compensation of ${rupees(group.total)} for delayed reversal of ${n === 1 ? "a failed transaction" : `${n} failed transactions`}`,
    "",
    "Sir/Madam,",
    "",
    `I am a customer of ${group.bank}. My account was debited for the ${n === 1 ? "transaction" : "transactions"} below, the ${n === 1 ? "payment" : "payments"} did not go through, and the money was not returned within the time the Reserve Bank of India allows.`,
    "",
    "EVIDENCE",
    "",
  );

  group.cases.forEach((c, i) => {
    const r = c.result!;
    const rule = RULES[r.ruleId];
    lines.push(
      `${i + 1}. ${rupees(c.amount)}, ${rule.system} (Table 1, row ${rule.row})`,
      `   Debited (T): ${prettyDate(r.txnDate)} | Due back by (T+${r.tatDays}): ${prettyDate(r.deadline)} | ${
        r.reversalDate ? `Returned: ${prettyDate(r.reversalDate)}` : `Not yet returned as of ${prettyDate(asOf)}`
      } | Days late: ${r.daysLate} | Compensation: ${rupees(c.rupees)}${r.running ? " so far" : ""}`,
      ...quoteOf(c.debitIds, byId).map((q) => `   Debit message: ${q}`),
      ...quoteOf(c.reversalIds, byId).map((q) => `   Reversal message: ${q}`),
      "",
    );
  });

  const cites = [...new Set(group.cases.map((c) => citationFor(c.txnDate!).full))];
  lines.push(
    "THE RULE",
    "",
    ...cites.map((c) => `${c}.`),
    `It sets the turnaround time for each payment system and compensation of Rs 100 for every day of delay beyond it. Days are counted as calendar days from T, the date of the transaction. It also says: "${SUO_MOTO_QUOTE}"`,
    "",
    "WHAT I ASK",
    "",
    `1. Credit ${rupees(group.total)} to my account as compensation for the ${n === 1 ? "delay" : "delays"} listed above.`,
  );
  let k = 2;
  if (group.running) {
    lines.push(
      `${k++}. Return the ${rupees(group.outstanding)} that is still outstanding, and add Rs 100 for each further day after ${prettyDate(asOf)} until it is credited.`,
    );
  }
  lines.push(
    `${k}. Send me a complaint reference number and a written reply.`,
    "",
    "If I do not hear from you within 30 days of your receiving this complaint, or if the reply does not settle it, I will take the matter to the RBI Ombudsman under the Reserve Bank - Integrated Ombudsman Scheme, 2026.",
    "",
    "Yours faithfully,",
    name,
  );
  return lines.join("\n");
}

/** RB-IOS 2026: wait 30 days after the bank receives the complaint, then file within 90 days. */
export function escalationDates(complaintDate: string): { opens: string; closes: string } {
  const opens = addDays(complaintDate, 30);
  return { opens, closes: addDays(opens, 90) };
}

export function ombudsmanDraft(group: BankGroup, asOf: string, profile: Profile): string {
  const { opens, closes } = escalationDates(profile.complaintDate);
  const name = profile.name.trim() || "[your name]";
  const rows = group.cases.map((c, i) => {
    const r = c.result!;
    const rule = RULES[r.ruleId];
    return `${i + 1}. ${rupees(c.amount)} debited on ${prettyDate(r.txnDate)} (${rule.system}, T+${r.tatDays}). Due back by ${prettyDate(r.deadline)}. ${
      r.reversalDate ? `Returned on ${prettyDate(r.reversalDate)}, ${r.daysLate} ${r.daysLate === 1 ? "day" : "days"} late` : `Not returned as of ${prettyDate(asOf)}`
    }. Compensation due: ${rupees(c.rupees)}${r.running ? " and rising by Rs 100 a day" : ""}.`;
  });
  return [
    "DRAFT FOR THE RBI OMBUDSMAN (file at https://cms.rbi.org.in, or call 14448 for help)",
    `Use this only if ${group.bank} has not replied by ${prettyDate(opens)}, or has replied and you are not satisfied. File no later than ${prettyDate(closes)}; if the bank writes to you, the 90 days run from its last message.`,
    "",
    "Scheme: Reserve Bank - Integrated Ombudsman Scheme, 2026",
    `Regulated entity: ${group.bank}`,
    `Complaint to the bank made on: ${prettyDate(profile.complaintDate)} (attach a copy and the bank's reference number)`,
    "Category: Digital payments / failed transaction, compensation not paid",
    "",
    "Facts of the complaint:",
    ...rows,
    "",
    `The bank was required to return each amount within the turnaround time and to pay Rs 100 a day for any delay, on its own, under ${[...new Set(group.cases.map((c) => citationFor(c.txnDate!).short))].join("; and ")}. I wrote to the bank on ${prettyDate(profile.complaintDate)} and have not received the compensation.`,
    "",
    `Relief sought: ${rupees(group.total)} in compensation${group.running ? `, the outstanding ${rupees(group.outstanding)}, and Rs 100 a day until it is credited` : ""}.`,
    "",
    "Declarations: this complaint is not pending before, and has not been decided by, any court, tribunal, arbitrator or other forum, and I have not filed it with the Ombudsman before.",
    "",
    name,
  ].join("\n");
}

const icsDate = (iso: string) => iso.replace(/-/g, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (m) => `\\${m}`).replace(/\r\n?|\n/g, "\\n");

/** Two all-day reminders: the day escalation opens and the last day to file. */
export function followUpIcs(complaintDate: string, bank: string, total: number): string {
  const { opens, closes } = escalationDates(complaintDate);
  const stamp = `${icsDate(complaintDate)}T000000Z`;
  const event = (date: string, uid: string, summary: string, description: string) => [
    "BEGIN:VEVENT",
    `UID:${uid}-${icsDate(complaintDate)}@harjana`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${icsDate(date)}`,
    `DTEND;VALUE=DATE:${icsDate(addDays(date, 1))}`,
    `SUMMARY:${icsText(summary)}`,
    `DESCRIPTION:${icsText(description)}`,
    "END:VEVENT",
  ];
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Harjana//Follow-up clock//EN",
    "CALSCALE:GREGORIAN",
    ...event(
      opens,
      "escalate",
      `${bank}: 30 days are up. Paid ${rupees(total)}? If not, go to the RBI Ombudsman`,
      `You complained to ${bank} on ${prettyDate(complaintDate)}. If the compensation has not been credited, file the Ombudsman draft at https://cms.rbi.org.in (help line 14448).`,
    ),
    ...event(
      closes,
      "lastday",
      `Last day to take the ${bank} complaint to the RBI Ombudsman`,
      `The 90-day window under the Reserve Bank - Integrated Ombudsman Scheme 2026 closes today unless the bank has written to you since.`,
    ),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
