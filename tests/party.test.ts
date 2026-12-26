import { describe, expect, test } from "vitest";
import { newSession, runTool } from "@/lib/agent/tools";

// Person or shop decides the deadline for UPI: T+1 or T+5.
const msgs = [
  { id: "m1", text: "Rs 3,000.00 debited from A/c [ACCT_1] on 17-12-26 to VPA [VPA_1]. UPI Ref [REF_1]" },
  { id: "m2", text: "Rs 3,000.00 credited to A/c [ACCT_1] on 20-12-26. Reversal of failed UPI txn Ref [REF_1]" },
  { id: "m3", text: "Rs 350.00 debited on 17-12-26 UPI to [NAME_1] ([VPA_2]) failed. Ref [REF_2]" },
  { id: "m4", text: "Rs 350.00 credited on 20-12-26 reversal Ref [REF_2]" },
  { id: "m5", text: "Rs 499.00 debited on 17-12-26 UPI to SWIGGY [VPA_3] failed. Ref [REF_3]" },
  { id: "m6", text: "Rs 499.00 credited on 26-12-26 reversal Ref [REF_3]" },
  { id: "m7", text: "Rs 80.00 debited on 17-12-26 UPI to [VPA_4] failed. Ref [REF_4]" },
  { id: "m8", text: "Rs 80.00 credited on 18-12-26 reversal Ref [REF_4]" },
];
const upi = (debit: string, rev: string, amount: number, type: string, reversal: string, extra: object = {}) => ({
  kind: "failed_transaction", debit_ids: [debit], reversal_ids: [rev], amount, payment_type: type, txn_date: "2026-12-17", reversal_date: reversal, reason: "r", ...extra,
});
const fresh = () => newSession(msgs, "2026-12-26");

describe("UPI person-or-shop evidence", () => {
  test("a bare handle is not enough when the answer changes the money", () => {
    const out = runTool(fresh(), "record_case", upi("m1", "m2", 3000, "upi_p2p", "2026-12-20"));
    expect(out.result.error).toMatch(/person/);
    expect(out.result.error).toMatch(/Rs 200/);
    expect(out.result.error).toMatch(/ask_user/);
  });
  test("quoting the handle itself as evidence is refused", () => {
    const out = runTool(fresh(), "record_case", upi("m1", "m2", 3000, "upi_p2p", "2026-12-20", { party_evidence: "[VPA_1]" }));
    expect(out.result.error).toMatch(/person/);
  });
  test("evidence that is not written in the cited messages is refused", () => {
    const out = runTool(fresh(), "record_case", upi("m1", "m2", 3000, "upi_merchant", "2026-12-20", { party_evidence: "Kumar Stores" }));
    expect(out.result.error).toMatch(/not written/);
  });
  test("a name token in the debit message settles it as a person", () => {
    const out = runTool(fresh(), "record_case", upi("m3", "m4", 350, "upi_p2p", "2026-12-20"));
    expect(out.result.error).toBeUndefined();
    expect(out.result.rupees).toBe(200);
  });
  test("a name token contradicts a merchant reading", () => {
    const out = runTool(fresh(), "record_case", upi("m3", "m4", 350, "upi_merchant", "2026-12-20", { party_evidence: "UPI" }));
    expect(out.result.error).toMatch(/person's name/);
  });
  test("a readable business name quoted from the message is accepted", () => {
    const out = runTool(fresh(), "record_case", upi("m5", "m6", 499, "upi_merchant", "2026-12-26", { party_evidence: "SWIGGY" }));
    expect(out.result.error).toBeUndefined();
    expect(out.result.rupees).toBe(400);
  });
  test("no evidence is demanded when both readings give the same result", () => {
    const out = runTool(fresh(), "record_case", upi("m7", "m8", 80, "upi_p2p", "2026-12-18"));
    expect(out.result.error).toBeUndefined();
  });
  test("after the user has answered the question, their word is the evidence", () => {
    const s = fresh();
    runTool(s, "ask_user", { question: "Is this a person or a shop?", about_ids: ["m1"] });
    s.answered = true;
    const out = runTool(s, "record_case", upi("m1", "m2", 3000, "upi_p2p", "2026-12-20"));
    expect(out.result.error).toBeUndefined();
  });
});
