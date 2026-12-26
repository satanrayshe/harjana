import { describe, expect, test } from "vitest";
import { newSession, runTool } from "@/lib/agent/tools";

const msgs = [
  { id: "m1", text: "Rs 3,300.00 debited on 28-12-26 via IMPS to [NAME_1]. Ref [REF_1]. Txn timed out, beneficiary not credited" },
  { id: "m2", text: "Rs 3,300.00 credited on 02-01-27. IMPS reversal Ref [REF_1]" },
  { id: "m3", text: "Rs 5,500.00 withdrawn at ATM on 30-12-26 from A/c [ACCT_1]. Cash not dispensed. Ref [REF_2]" },
  { id: "m4", text: "IMPS Ref [REF_1] failed. Rs 3,300.00 will be returned." },
  { id: "m5", text: "Your OTP is 4821 for a txn of Rs 3,300.00" },
  { id: "m6", text: "Aapke A/c [ACCT_1] se Rs 600.00 kat gaye 30-12-26 ko. Txn fail ho gaya. Ref [REF_3]" },
];
const fresh = () => newSession(msgs, "2027-01-10");
const c1 = { kind: "failed_transaction", debit_ids: ["m1"], reversal_ids: ["m2"], amount: 3300, payment_type: "imps", txn_date: "2026-12-28", reversal_date: "2027-01-02", reason: "r" };
const ignore = (...ids: string[]) => ids.map((id) => ({ id, reason: "set aside" }));

describe("finish looks again at failed payments that were set aside", () => {
  test("setting aside a failed debit that is in no case is challenged, and the message is named", () => {
    const s = fresh();
    runTool(s, "record_case", c1);
    const out = runTool(s, "finish", { ignored: ignore("m3", "m4", "m5", "m6"), summary: "x" });
    expect(out.done).toBeFalsy();
    expect(out.result.error).toMatch(/m3/);
    expect(out.result.error).toMatch(/m6/);
  });
  test("a failure notice for a transaction already recorded is not challenged", () => {
    const s = fresh();
    runTool(s, "record_case", c1);
    const out = runTool(s, "finish", { ignored: ignore("m3", "m4", "m5", "m6"), summary: "x" });
    expect(out.result.error).not.toMatch(/m4/);
    expect(out.result.error).not.toMatch(/m5/);
  });
  test("the challenge is made once: finishing again with the same list is accepted", () => {
    const s = fresh();
    runTool(s, "record_case", c1);
    runTool(s, "finish", { ignored: ignore("m3", "m4", "m5", "m6"), summary: "x" });
    const again = runTool(s, "finish", { ignored: ignore("m3", "m4", "m5", "m6"), summary: "x" });
    expect(again.done).toBe(true);
  });
  test("no challenge when the failed debits were recorded", () => {
    const s = fresh();
    runTool(s, "record_case", c1);
    runTool(s, "record_case", { kind: "failed_transaction", debit_ids: ["m3"], reversal_ids: [], amount: 5500, payment_type: "atm", txn_date: "2026-12-30", reason: "r" });
    runTool(s, "record_case", { kind: "failed_transaction", debit_ids: ["m6"], reversal_ids: [], amount: 600, payment_type: "imps", txn_date: "2026-12-30", reason: "r" });
    expect(runTool(s, "finish", { ignored: ignore("m4", "m5"), summary: "x" }).done).toBe(true);
  });
});

describe("needs_evidence comes after asking, not instead of it", () => {
  const noDate = [{ id: "m1", text: "Rs 8,000 debited from A/c [ACCT_1] at ATM. Cash not dispensed. Ref [REF_1]" }];
  const rec = { kind: "needs_evidence", debit_ids: ["m1"], reversal_ids: [], amount: 8000, reason: "No date.", missing: "The date of the withdrawal." };
  test("while the one question is unused, needs_evidence is refused and the agent is told to ask", () => {
    const out = runTool(newSession(noDate, "2026-12-20"), "record_case", rec);
    expect(out.result.error).toMatch(/ask_user/);
  });
  test("after the user has been asked, needs_evidence is accepted", () => {
    const s = newSession(noDate, "2026-12-20");
    runTool(s, "ask_user", { question: "When?", about_ids: ["m1"] });
    expect(runTool(s, "record_case", rec).result.error).toBeUndefined();
  });
});
