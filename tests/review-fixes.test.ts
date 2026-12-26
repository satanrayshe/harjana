import { describe, expect, test } from "vitest";
import { MAX_TURNS, resumeAgent, runAgent, type Content, type ModelClient, type Part } from "@/lib/agent/loop";
import { newSession, runTool } from "@/lib/agent/tools";
import type { AgentEvent } from "@/lib/agent/types";
import { findLeaks, redact } from "@/lib/privacy/redact";
import { computeClaim } from "@/lib/rules/compute";
import { datesIn } from "@/lib/rules/dates";

describe("names next to bank words are still hidden", () => {
  test.each([
    ["IMPS to Meena Iyer A/c XX9012 failed", "Meena"],
    ["Rs 500 sent to Rohan Verma Ref 635012345678", "Rohan"],
    ["Rs 500 received from RAHUL KUMAR UPI Ref No 635012345678", "RAHUL"],
    ["paid to Priya Sharma Avl bal Rs 2,000", "Priya"],
    ["paid to Rohan Verma On 05-12-26", "Verma"],
  ])("%s", (text, name) => {
    const r = redact(text);
    expect(r.text).not.toContain(name);
    expect(r.counts.NAME).toBe(1);
  });
  test("a name does not swallow the next message", () => {
    const r = redact("Rs 500 paid to Rohan Verma\n\nHDFC Bank: Rs 20 debited");
    expect(r.text).not.toContain("Rohan");
    expect(r.text).toContain("HDFC Bank");
  });
  test("a business after 'to' is still kept in clear", () => {
    expect(redact("paid to Sri Balaji Medical Stores Ref 635012345678").text).toContain("Sri Balaji Medical Stores");
  });
});

describe("the redactor hides everything the server would refuse", () => {
  test.each(["NEFT-SBIN426123456789-ACME", "NEFT/HDFCN52026120312345678/RENT", "TXN634512345678 done"])("%s", (text) => {
    expect(findLeaks(redact(text).text)).toEqual([]);
  });
  test("a quantity times an amount is not taken for an account mask", () => {
    expect(redact("Paid Rs 2 x 1500 at store").text).toContain("1500");
  });
  test("a single-x mask after an account word is still hidden", () => {
    expect(redact("debited from A/c X4411 on 05-12-26").text).not.toContain("4411");
  });
});

describe("dates", () => {
  const asOf = "2026-12-20";
  test("a year followed by a full stop or comma is kept", () => {
    expect(datesIn("debited on 05-Dec-24. Ref", asOf)).toEqual(["2024-12-05"]);
    expect(datesIn("on 05 Dec 2024, Ref", asOf)).toEqual(["2024-12-05"]);
  });
  test("words that only start like a month are not dates", () => {
    expect(datesIn("Rs 20 declined at POS", asOf)).toEqual([]);
    expect(datesIn("Rs 25 may be reversed", asOf)).toEqual([]);
    expect(datesIn("Rs 3 marked as failed", asOf)).toEqual([]);
  });
  test("month-first and ordinal forms are read", () => {
    expect(datesIn("on Dec 3, 2026 at ATM", asOf)).toEqual(["2026-12-03"]);
    expect(datesIn("on 3rd Dec 2026", asOf)).toEqual(["2026-12-03"]);
    expect(datesIn("on December 3 2026", asOf)).toEqual(["2026-12-03"]);
    expect(datesIn("on 3 December 2026", asOf)).toEqual(["2026-12-03"]);
    expect(datesIn("on 07DEC26", asOf)).toEqual(["2026-12-07"]);
  });
});

describe("compute", () => {
  test("a reversal dated after the run date is refused", () => {
    expect(() => computeClaim({ txnDate: "2026-12-01", ruleId: "imps", reversalDate: "2027-03-01", asOf: "2026-12-20" })).toThrow(/after/);
  });
});

const msgs = [
  { id: "m1", text: "Rs 8,000 debited from A/c [ACCT_1] at ATM. Cash not dispensed. Ref [REF_1]" },
  { id: "m2", text: "Rs 1,300.00 debited on 02-12-26 via IMPS. Ref [REF_2]. Beneficiary not credited" },
  { id: "m3", text: "Dear [NAME_1], Rs 640.00 debited on 05-12-26 via UPI to merchant VPA [VPA_1]. Ref [REF_3]. Payment failed" },
  { id: "m4", text: "Rs 640.00 credited on 10-12-26. UPI reversal Ref [REF_3]" },
];
const ask = { question: "When did you try to withdraw Rs 8,000?", about_ids: ["m1"] };
const m2case = (txn: string) => ({ kind: "failed_transaction", debit_ids: ["m2"], reversal_ids: [], amount: 1300, payment_type: "imps", txn_date: txn, reason: "r" });

describe("asking one question does not switch the checks off", () => {
  test("ask_user must say which messages it is about", () => {
    const s = newSession(msgs, "2026-12-20");
    expect(runTool(s, "ask_user", { question: "When?" }).result.error).toMatch(/about_ids/);
  });
  test("before the answer arrives, an invented date on another message is still refused", () => {
    const s = newSession(msgs, "2026-12-20");
    runTool(s, "ask_user", ask);
    expect(runTool(s, "record_case", m2case("2026-01-01")).result.error).toMatch(/not written/);
  });
  test("after the answer, only the messages the question was about are relaxed", () => {
    const s = newSession(msgs, "2026-12-20");
    runTool(s, "ask_user", ask);
    s.answered = true;
    expect(runTool(s, "record_case", m2case("2026-01-01")).result.error).toMatch(/not written/);
    const m1 = runTool(s, "record_case", { kind: "failed_transaction", debit_ids: ["m1"], reversal_ids: [], amount: 8000, payment_type: "atm", txn_date: "2026-12-01", reason: "user gave the date" });
    expect(m1.result.error).toBeUndefined();
  });
});

describe("person or shop", () => {
  const upi = (type: string, extra: Record<string, unknown> = {}) => ({ kind: "failed_transaction", debit_ids: ["m3"], reversal_ids: ["m4"], amount: 640, payment_type: type, txn_date: "2026-12-05", reversal_date: "2026-12-10", reason: "r", ...extra });
  test("the customer's own name after 'Dear' is not evidence that the payee is a person", () => {
    expect(runTool(newSession(msgs, "2026-12-20"), "record_case", upi("upi_p2p")).result.error).toBeTruthy();
  });
  test("generic banking words are not evidence of a shop", () => {
    expect(runTool(newSession(msgs, "2026-12-20"), "record_case", upi("upi_merchant", { party_evidence: "Payment failed" })).result.error).toBeTruthy();
  });
  test("the word merchant in the message is evidence of a shop", () => {
    expect(runTool(newSession(msgs, "2026-12-20"), "record_case", upi("upi_merchant", { party_evidence: "to merchant VPA" })).result.error).toBeUndefined();
  });
});

describe("free text coming back from the model is capped", () => {
  test("summary and reasons", () => {
    const s = newSession([{ id: "m1", text: "hello" }], "2026-12-20");
    runTool(s, "finish", { ignored: [{ id: "m1", reason: "x".repeat(5000) }], summary: "y".repeat(5000) });
    expect(s.summary.length).toBeLessThanOrEqual(600);
    expect(s.ignored[0].reason.length).toBeLessThanOrEqual(300);
  });
});

function scripted(turns: Part[][]): ModelClient & { seen: Content[][] } {
  let i = 0;
  const seen: Content[][] = [];
  return { seen, async generate(contents) { seen.push(structuredClone(contents)); return { model: "test", parts: turns[i++] ?? [{ text: "" }] }; } };
}
const call = (name: string, args: Record<string, unknown>, id?: string): Part => ({ functionCall: { name, args, ...(id ? { id } : {}) } });

describe("pause and resume", () => {
  test("a question asked on the last turn can still be answered and used", async () => {
    const filler = Array.from({ length: MAX_TURNS - 1 }, () => [call("lookup_rule", { payment_type: "atm" })]);
    const first = scripted([...filler, [call("ask_user", ask)]]);
    const events: AgentEvent[] = [];
    await runAgent({ messages: msgs.slice(0, 1), asOf: "2026-12-20" }, first, (e) => events.push(e));
    const q = events.find((e) => e.t === "question") as Extract<AgentEvent, { t: "question" }>;
    expect(q).toBeTruthy();
    const second = scripted([
      [call("record_case", { kind: "failed_transaction", debit_ids: ["m1"], reversal_ids: [], amount: 8000, payment_type: "atm", txn_date: "2026-12-01", reason: "r" })],
      [call("finish", { ignored: [], summary: "s" })],
    ]);
    const after: AgentEvent[] = [];
    await resumeAgent(q.state, "1 December 2026", second, (e) => after.push(e));
    expect(after.at(-1)?.t).toBe("done");
  });
  test("tool responses go back in the order the calls were made", async () => {
    const first = scripted([[call("ask_user", ask, "a"), call("lookup_rule", { payment_type: "atm" }, "b")]]);
    const events: AgentEvent[] = [];
    await runAgent({ messages: msgs.slice(0, 1), asOf: "2026-12-20" }, first, (e) => events.push(e));
    const q = events.find((e) => e.t === "question") as Extract<AgentEvent, { t: "question" }>;
    const second = scripted([[call("finish", { ignored: [], summary: "s" })]]);
    await resumeAgent(q.state, "1 December 2026", second, () => {});
    const last = second.seen[0].at(-1)!;
    expect(last.parts.map((p) => p.functionResponse?.name)).toEqual(["ask_user", "lookup_rule"]);
  });
});
