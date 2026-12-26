import { computeClaim, isRealDate } from "@/lib/rules/compute";
import { datesIn } from "@/lib/rules/dates";
import { rupees } from "@/lib/format";
import { stripTokens } from "@/lib/privacy/redact";
import { citationFor, RULE_IDS, RULES, type RuleId } from "@/lib/rules/table";
import type { CaseKind, CaseRecord, Msg, Session, ToolOutcome } from "./types";

export function newSession(messages: Msg[], asOf: string): Session {
  return { messages, asOf, cases: [], ignored: [], summary: "", questionAsked: false, askedAbout: [], answered: false, refChallenged: [], finishChallenged: [], nextCase: 1 };
}

const KINDS: CaseKind[] = ["failed_transaction", "merchant_dispute", "fraud", "out_of_scope", "needs_evidence"];
const TYPE_LIST = RULE_IDS.join(", ");

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : []);
const isRule = (v: unknown): v is RuleId => typeof v === "string" && v in RULES;
const fail = (error: string): ToolOutcome => ({ result: { error } });

/** Every plain number written in a message, with commas removed and tokens ignored. */
export function numbersIn(text: string): number[] {
  return (stripTokens(text).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, ""))).filter(Number.isFinite);
}

/** Failure wording in English, Hinglish and Hindi. Used only to prompt a second look, never to decide. */
const FAILURE_WORDS = /fail|declin|unsuccessful|not dispensed|not received|not credited|did not credit|timed out|could not|not confirmed|not generated|asafal|\u0935\u093f\u092b\u0932|\u0905\u0938\u092b\u0932|\u0928\u0939\u0940\u0902 \u0928\u093f\u0915\u0932/i;
const refsIn = (text: string): string[] => text.match(/\[REF_\d+\]/g) ?? [];

function lookupRule(args: Record<string, unknown>): ToolOutcome {
  if (!isRule(args.payment_type)) return fail(`Unknown payment_type. Use one of: ${TYPE_LIST}.`);
  const r = RULES[args.payment_type];
  return {
    result: {
      payment_type: r.id,
      table_row: r.row,
      system: r.system,
      incident: r.incident,
      tat_days: r.tatDays,
      rupees_per_day_late: r.perDayRupees,
      quote: r.quote,
      counted_in: "calendar days; a reversal on day T + tat_days is on time",
    },
  };
}

function computeTool(s: Session, args: Record<string, unknown>): ToolOutcome {
  if (!isRule(args.payment_type)) return fail(`Unknown payment_type. Use one of: ${TYPE_LIST}.`);
  const txnDate = str(args.txn_date);
  if (!txnDate) return fail("txn_date is required as yyyy-mm-dd.");
  try {
    const r = computeClaim({ txnDate, ruleId: args.payment_type, reversalDate: str(args.reversal_date), asOf: s.asOf });
    return { result: { deadline: r.deadline, status: r.status, days_late: r.daysLate, rupees: r.rupees, running: r.running, as_of: r.asOf } };
  } catch (e) {
    return fail((e as Error).message);
  }
}

/**
 * UPI to a person is T+1 and UPI to a shop is T+5. When the two readings give
 * different money, the choice has to rest on words in the messages (or on the
 * user's answer), not on a guess about a handle.
 */
/** The user's answer stands in for written evidence, but only for the messages the question was about. */
const answeredFor = (s: Session, ids: string[]): boolean => s.answered && ids.some((id) => s.askedAbout.includes(id));

// Words any bank alert contains. Quoting only these says nothing about who was paid.
const GENERIC = new Set(
  `upi vpa imps neft ref txn transaction payment paid pay failed fail failure declined unsuccessful amt amount rs inr will be is was has been have
  reversed reversal refund refunded credited debited credit debit your you account a c ac bank to from the of on in at for and not could
  completed complete processed initiated within days working money sent received transfer transferred id no number dear customer via by`.split(/\s+/),
);

function partyProblem(s: Session, c: CaseRecord, evidence: string | null, texts: string[]): string | null {
  if ((c.paymentType !== "upi_p2p" && c.paymentType !== "upi_merchant") || !c.txnDate || answeredFor(s, [...c.debitIds, ...c.reversalIds])) return null;
  let asPerson, asShop;
  try {
    asPerson = computeClaim({ txnDate: c.txnDate, ruleId: "upi_p2p", reversalDate: c.reversalDate, asOf: s.asOf });
    asShop = computeClaim({ txnDate: c.txnDate, ruleId: "upi_merchant", reversalDate: c.reversalDate, asOf: s.asOf });
  } catch {
    return null; // the date error is reported by the main check
  }
  if (asPerson.rupees === asShop.rupees && asPerson.status === asShop.status) return null;
  const stakes = `It matters here: ${rupees(asPerson.rupees)} if the payee is a person (T+1), ${rupees(asShop.rupees)} if it is a shop or biller (T+5).`;
  // "Dear [NAME_1]" is the customer, not the payee.
  const named = texts.some((t) => /\[NAME_\d+\]/.test(t.replace(/\bdear\s+\[NAME_\d+\]/gi, " ")));
  if (c.paymentType === "upi_p2p" && named) return null;
  const words = stripTokens(evidence ?? "").trim();
  const sayNothing = !(words.toLowerCase().match(/[a-z]{3,}/g) ?? []).some((w) => !GENERIC.has(w));
  if (named && sayNothing) return `The message gives a person's name ([NAME_n]), which points to upi_p2p, not upi_merchant. ${stakes}`;
  if (sayNothing) {
    return `Nothing cited shows whether the payee is a person or a shop; a UPI handle alone does not say. ${stakes} If words in the messages settle it, record again with party_evidence quoting them exactly. If nothing does, ask the user with ask_user (pass what_if).`;
  }
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ");
  if (!texts.some((t) => norm(t).includes(norm(words)))) {
    return `party_evidence "${words.slice(0, 60)}" is not written in the cited messages. Quote the exact words, or ask the user with ask_user.`;
  }
  return null;
}

function recordCase(s: Session, args: Record<string, unknown>): ToolOutcome {
  const kind = args.kind as CaseKind;
  if (!KINDS.includes(kind)) return fail(`kind must be one of: ${KINDS.join(", ")}.`);
  const debitIds = ids(args.debit_ids);
  const reversalIds = ids(args.reversal_ids);
  const reason = str(args.reason)?.slice(0, 300) ?? null;
  if (debitIds.length === 0) return fail("debit_ids must name at least one message.");
  if (!reason) return fail("reason is required: one sentence on the evidence.");

  const byId = new Map(s.messages.map((m) => [m.id, m]));
  const unknown = [...debitIds, ...reversalIds].filter((id) => !byId.has(id));
  if (unknown.length) return fail(`No such message: ${unknown.join(", ")}. Valid ids run from ${s.messages[0]?.id} to ${s.messages.at(-1)?.id}.`);
  const both = debitIds.filter((id) => reversalIds.includes(id));
  if (both.length) return fail(`${both.join(", ")} cannot be both the debit and the reversal.`);

  const amount = Number(args.amount);
  if (!Number.isFinite(amount) || amount <= 0) return fail("amount must be the transaction amount in rupees, a positive number.");
  for (const id of [...debitIds, ...reversalIds]) {
    const found = numbersIn(byId.get(id)!.text);
    if (!found.some((n) => Math.abs(n - amount) < 0.005)) {
      return fail(
        `${id} does not mention ${rupees(amount)}. Numbers in ${id}: ${found.join(", ") || "none"}. A debit and its reversal carry the same amount; pick the right message or drop it.`,
      );
    }
  }

  // A case that shares a debit message with this one is being corrected: replace it.
  const replaced = s.cases.filter((c) => c.debitIds.some((id) => debitIds.includes(id)));
  const others = s.cases.filter((c) => !replaced.includes(c));

  for (const c of others) {
    const taken = [...debitIds, ...reversalIds].filter((id) => c.debitIds.includes(id) || c.reversalIds.includes(id));
    if (taken.length) return fail(`${taken.join(", ")} is already used in ${c.caseId}. One message cannot support two cases.`);
    const theirRefs = new Set(c.debitIds.flatMap((id) => refsIn(byId.get(id)!.text)));
    const shared = debitIds.flatMap((id) => refsIn(byId.get(id)!.text)).filter((r) => theirRefs.has(r));
    if (shared.length) {
      return fail(
        `These debit messages carry the same reference ${shared[0]} as ${c.caseId}, so they are the same transaction (banks often send an alert twice). Add them to that case's debit_ids instead of opening a new case.`,
      );
    }
  }

  const base: CaseRecord = {
    caseId: replaced[0]?.caseId ?? `c${s.nextCase}`,
    kind,
    verdict: "refused",
    rupees: 0,
    debitIds,
    reversalIds,
    amount,
    bank: str(args.bank)?.slice(0, 60) ?? null,
    counterparty: str(args.counterparty)?.slice(0, 80) ?? null,
    paymentType: isRule(args.payment_type) ? args.payment_type : null,
    txnDate: str(args.txn_date),
    reversalDate: str(args.reversal_date),
    reason,
    missing: str(args.missing)?.slice(0, 300) ?? null,
    result: null,
  };

  if (kind === "needs_evidence") {
    if (!base.missing) return fail("missing is required for needs_evidence: say exactly what the user must find.");
    if (!s.questionAsked) {
      return fail("You have not used your one question. The user may simply know this: ask with ask_user, naming the amount and what you need. Record needs_evidence only if their answer does not settle it.");
    }
    base.verdict = "needs_evidence";
  } else if (kind === "failed_transaction") {
    if (!base.paymentType) return fail(`payment_type is required for a failed transaction. One of: ${TYPE_LIST}.`);
    if (!base.txnDate) return fail("txn_date is required as yyyy-mm-dd.");
    if (base.reversalDate && reversalIds.length === 0) return fail("reversal_date was given but reversal_ids is empty. Cite the message that shows the money coming back, or set reversal_date to null.");
    if (!base.reversalDate && reversalIds.length > 0) return fail("reversal_ids were given but reversal_date is missing.");

    for (const [label, value] of [["txn_date", base.txnDate], ["reversal_date", base.reversalDate]] as const) {
      if (value && !isRealDate(value)) return fail(`${label} "${value}" is not a real calendar date in yyyy-mm-dd form.`);
    }
    // Dates must be written in the cited messages, unless the user was asked about these messages and has answered.
    if (!answeredFor(s, [...debitIds, ...reversalIds])) {
      const written = (list: string[]) => list.map((id) => `${id}: ${datesIn(byId.get(id)!.text, s.asOf).join(", ") || "none"}`).join("; ");
      const inDebit = debitIds.flatMap((id) => datesIn(byId.get(id)!.text, s.asOf));
      const inReversal = reversalIds.flatMap((id) => datesIn(byId.get(id)!.text, s.asOf));
      if (inDebit.length === 0 && !inReversal.includes(base.txnDate)) {
        return fail(`There is no date written in ${debitIds.join(", ")}, so txn_date ${base.txnDate} would be a guess. Ask the user for the date with ask_user, or record needs_evidence.`);
      }
      if (inDebit.length > 0 && !inDebit.includes(base.txnDate) && !inReversal.includes(base.txnDate)) {
        return fail(`txn_date ${base.txnDate} is not written in the debit message. Dates found (bank dates are day-first) - ${written(debitIds)}.`);
      }
      if (base.reversalDate && !inReversal.includes(base.reversalDate)) {
        return fail(
          inReversal.length
            ? `reversal_date ${base.reversalDate} is not written in the reversal message. Dates found (bank dates are day-first) - ${written(reversalIds)}.`
            : `There is no date written in ${reversalIds.join(", ")}, so reversal_date would be a guess. Ask the user with ask_user, or record needs_evidence.`,
        );
      }
    }

    const party = partyProblem(s, base, str(args.party_evidence), [...debitIds, ...reversalIds].map((id) => byId.get(id)!.text));
    if (party) return fail(party);

    const debitRefs = new Set(debitIds.flatMap((id) => refsIn(byId.get(id)!.text)));
    const revRefs = reversalIds.flatMap((id) => refsIn(byId.get(id)!.text));
    const key = `${debitIds.join("+")}>${reversalIds.join("+")}`;
    if (debitRefs.size > 0 && revRefs.length > 0 && !revRefs.some((r) => debitRefs.has(r)) && !str(args.reference_mismatch_reason) && !s.refChallenged.includes(key)) {
      s.refChallenged.push(key);
      return fail(
        `The credit (${reversalIds.join(", ")}) carries a different reference number from the debit (${debitIds.join(", ")}). It may be a refund for some other payment. Look for a better match. If you are sure it is the reversal of this debit, record again with reference_mismatch_reason.`,
      );
    }
    try {
      base.result = computeClaim({ txnDate: base.txnDate, ruleId: base.paymentType, reversalDate: base.reversalDate, asOf: s.asOf });
    } catch (e) {
      return fail((e as Error).message);
    }
    base.rupees = base.result.rupees;
    base.verdict = base.result.rupees > 0 ? "owed" : base.result.status === "not_reversed_within_window" ? "not_yet" : "not_owed";
  }

  s.cases = [...others, base];
  if (!replaced.length) s.nextCase += 1;
  return {
    result: {
      recorded: base.caseId,
      replaced_earlier_record: replaced.length > 0,
      verdict: base.verdict,
      rupees: base.rupees,
      ...(base.result ? { deadline: base.result.deadline, status: base.result.status, days_late: base.result.daysLate } : {}),
      ...(base.txnDate ? { cite: citationFor(base.txnDate).short } : {}),
    },
  };
}

function askUser(s: Session, args: Record<string, unknown>): ToolOutcome {
  const question = str(args.question);
  if (!question) return fail("question is required.");
  const about = ids(args.about_ids).filter((id) => s.messages.some((m) => m.id === id));
  if (about.length === 0) return fail("about_ids is required: name the message(s) the question is about, by id.");
  if (s.questionAsked) {
    return fail("Only one question is allowed per run and it has been used. Decide with the evidence you have; record anything still undecidable as needs_evidence.");
  }
  const w = args.what_if as Record<string, unknown> | undefined;
  if (w && isRule(w.payment_type_a) && isRule(w.payment_type_b) && str(w.txn_date)) {
    try {
      const a = computeClaim({ txnDate: str(w.txn_date)!, ruleId: w.payment_type_a, reversalDate: str(w.reversal_date), asOf: s.asOf });
      const b = computeClaim({ txnDate: str(w.txn_date)!, ruleId: w.payment_type_b, reversalDate: str(w.reversal_date), asOf: s.asOf });
      if (a.rupees === b.rupees && a.status === b.status) {
        return {
          result: {
            no_need_to_ask: true,
            why: `Both ${w.payment_type_a} and ${w.payment_type_b} give ${a.status} and ${rupees(a.rupees)}. Record the case with either type and say so in the reason.`,
          },
        };
      }
    } catch (e) {
      return fail((e as Error).message);
    }
  }
  s.questionAsked = true;
  s.askedAbout = about;
  return { result: { asked: true }, pause: true };
}

function finish(s: Session, args: Record<string, unknown>): ToolOutcome {
  const ignored = Array.isArray(args.ignored)
    ? (args.ignored as Record<string, unknown>[]).map((i) => ({ id: String(i?.id ?? ""), reason: (str(i?.reason) ?? "not a failed payment").slice(0, 300) }))
    : [];
  const covered = new Set([...s.cases.flatMap((c) => [...c.debitIds, ...c.reversalIds]), ...ignored.map((i) => i.id)]);
  const left = s.messages.map((m) => m.id).filter((id) => !covered.has(id));
  if (left.length) {
    return fail(`Not finished: ${left.join(", ")} ${left.length === 1 ? "is" : "are"} in no case and not ignored. Read ${left.length === 1 ? "it" : "them"} again; record a case or list under ignored with a reason.`);
  }
  // A failed payment with no reversal has nothing to pair with, so it is the easiest claim to drop.
  // Anything set aside that reads like a failure, and is not part of a recorded transaction, gets one second look.
  const byId = new Map(s.messages.map((m) => [m.id, m.text]));
  const caseRefs = new Set(s.cases.flatMap((c) => [...c.debitIds, ...c.reversalIds]).flatMap((id) => refsIn(byId.get(id) ?? "")));
  const doubtful = ignored
    .map((i) => i.id)
    .filter((id) => byId.has(id) && !s.finishChallenged.includes(id))
    .filter((id) => {
      const text = byId.get(id)!;
      return FAILURE_WORDS.test(text) && numbersIn(text).length > 0 && !refsIn(text).some((r) => caseRefs.has(r));
    });
  if (doubtful.length) {
    s.finishChallenged.push(...doubtful);
    return fail(
      `Before finishing, look again at ${doubtful.join(", ")}: ${doubtful.length === 1 ? "it mentions" : "they mention"} a failed or declined transaction and ${doubtful.length === 1 ? "is" : "are"} being set aside. If money left the account and did not come back in time, that is a claim even with no reversal message: record it. If it is not covered (nothing was debited, a seller's refund, international, fraud), record it with that kind so the user sees why. If it truly is nothing, call finish again.`,
    );
  }
  s.ignored = ignored.filter((i) => s.messages.some((m) => m.id === i.id));
  s.summary = (str(args.summary) ?? "").slice(0, 600);
  return { result: { finished: true, cases: s.cases.length }, done: true };
}

export function runTool(s: Session, name: string, args: Record<string, unknown>): ToolOutcome {
  const a = args && typeof args === "object" ? args : {};
  switch (name) {
    case "lookup_rule":
      return lookupRule(a);
    case "compute_claim":
      return computeTool(s, a);
    case "record_case":
      return recordCase(s, a);
    case "ask_user":
      return askUser(s, a);
    case "finish":
      return finish(s, a);
    default:
      return fail(`Unknown tool "${name}". Tools: lookup_rule, compute_claim, record_case, ask_user, finish.`);
  }
}

const S = "STRING";
const idList = { type: "ARRAY", items: { type: S } };
const payType = { type: S, enum: RULE_IDS };
const isoDate = (d: string) => ({ type: S, description: `${d}, as yyyy-mm-dd`, nullable: true });

/** Function declarations in the Gemini REST schema. */
export const TOOL_DECLARATIONS = [
  {
    name: "lookup_rule",
    description: "Read one row of RBI Table 1: the reversal deadline (T + days), the Rs 100 per day rate and the quoted text.",
    parameters: { type: "OBJECT", properties: { payment_type: payType }, required: ["payment_type"] },
  },
  {
    name: "compute_claim",
    description: "Exact date maths for one transaction: deadline, days late and rupees as of the run date. Use it to test a reading before recording, or to compare two payment types.",
    parameters: {
      type: "OBJECT",
      properties: { payment_type: payType, txn_date: isoDate("Day of the debit"), reversal_date: isoDate("Day the money came back, or null if it has not") },
      required: ["payment_type", "txn_date"],
    },
  },
  {
    name: "record_case",
    description:
      "Record one transaction and the evidence for it. The server checks the evidence (message ids, matching amounts, references, dates), computes the money itself and returns an error if something does not add up. Recording the same debit again replaces the earlier record.",
    parameters: {
      type: "OBJECT",
      properties: {
        kind: { type: S, enum: KINDS, description: "failed_transaction: debited but the payment did not go through. merchant_dispute: the payment succeeded and the quarrel is with the seller (goods, cancellation, refund). fraud: unauthorised or scam. out_of_scope: international, or the customer's own mistake. needs_evidence: cannot be decided from these messages." },
        debit_ids: { ...idList, description: "Ids of the message(s) showing the debit. Put duplicate alerts of the same debit here together." },
        reversal_ids: { ...idList, description: "Ids of the message(s) showing this same money coming back. Empty if it has not." },
        amount: { type: "NUMBER", description: "Transaction amount in rupees" },
        payment_type: { ...payType, nullable: true },
        txn_date: isoDate("Day of the debit"),
        reversal_date: isoDate("Day the money came back"),
        bank: { type: S, nullable: true, description: "The user's bank as named in the messages" },
        counterparty: { type: S, nullable: true, description: "Who was being paid, as written (a token is fine)" },
        reason: { type: S, description: "One or two plain sentences on what the evidence shows" },
        missing: { type: S, nullable: true, description: "For needs_evidence: exactly what the user must find" },
        party_evidence: { type: S, nullable: true, description: "For UPI: the exact words in the message that show the payee is a person or a business, e.g. the shop's name. Leave empty if only a handle is given." },
        reference_mismatch_reason: { type: S, nullable: true, description: "Only after a reference-number challenge: why this credit is still the right reversal" },
      },
      required: ["kind", "debit_ids", "reversal_ids", "amount", "reason"],
    },
  },
  {
    name: "ask_user",
    description:
      "Stop and ask the user ONE precise question, only when the answer changes the money or the verdict and the messages cannot settle it. Allowed once per run. For a person-or-merchant doubt, pass what_if so the server can check that the answer matters.",
    parameters: {
      type: "OBJECT",
      properties: {
        question: { type: S, description: "A single question a non-expert can answer in a few words. Name the amount and date." },
        about_ids: idList,
        what_if: {
          type: "OBJECT",
          nullable: true,
          properties: { txn_date: isoDate("Day of the debit"), reversal_date: isoDate("Day the money came back"), payment_type_a: payType, payment_type_b: payType },
        },
      },
      required: ["question", "about_ids"],
    },
  },
  {
    name: "finish",
    description: "End the run once every message is either cited in a case or listed here as ignored. The server refuses if any message is unaccounted for.",
    parameters: {
      type: "OBJECT",
      properties: {
        ignored: { type: "ARRAY", items: { type: "OBJECT", properties: { id: { type: S }, reason: { type: S } }, required: ["id", "reason"] } },
        summary: { type: S, description: "Two or three plain sentences for the user" },
      },
      required: ["ignored", "summary"],
    },
  },
];
