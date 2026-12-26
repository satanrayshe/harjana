import { describe, expect, test } from "vitest";
import { newSession, runTool } from "@/lib/agent/tools";

const msgs = [
  { id: "m1", text: "Rs.2,499.00 debited from A/c [ACCT_1] on 01-12-26 to [VPA_1] SRI BALAJI MEDICAL STORES UPI Ref [REF_1]" },
  { id: "m2", text: "Rs.2,499.00 debited from A/c [ACCT_1] on 01-12-26 to [VPA_1] SRI BALAJI MEDICAL STORES UPI Ref [REF_1]" },
  { id: "m3", text: "Rs 2499 credited to A/c [ACCT_1] on 09-12-26. Reversal of UPI Ref [REF_1]" },
  { id: "m4", text: "Rs 2,499.00 credited to A/c [ACCT_1] on 03-12-26 refund from AMAZON Ref [REF_2]" },
  { id: "m5", text: "Your OTP is 4821. Do not share." },
  { id: "m6", text: "Rs 800 debited at ATM on 02-12-26, cash not dispensed. A/c [ACCT_1]" },
];
const fresh = () => newSession(msgs, "2026-12-20");
const base = {
  kind: "failed_transaction",
  debit_ids: ["m1", "m2"],
  reversal_ids: ["m3"],
  amount: 2499,
  payment_type: "upi_merchant",
  txn_date: "2026-12-01",
  reversal_date: "2026-12-09",
  bank: "HDFC Bank",
  party_evidence: "SRI BALAJI MEDICAL STORES",
  reason: "Debited, merchant never confirmed, reversed on 9 Dec.",
};

describe("record_case validator", () => {
  test("a valid late reversal is recorded and the money comes from code, not the model", () => {
    const s = fresh();
    const out = runTool(s, "record_case", { ...base, rupees: 99999 });
    expect(out.result.error).toBeUndefined();
    expect(s.cases[0].verdict).toBe("owed");
    expect(s.cases[0].rupees).toBe(300);
    expect(s.cases[0].result?.deadline).toBe("2026-12-06");
  });
  test("an unknown message id is rejected", () => {
    const out = runTool(fresh(), "record_case", { ...base, reversal_ids: ["m99"] });
    expect(out.result.error).toMatch(/m99/);
  });
  test("a credit for a different amount cannot be used as the reversal", () => {
    const out = runTool(fresh(), "record_case", { ...base, debit_ids: ["m6"], reversal_ids: ["m3"], amount: 800, payment_type: "atm", txn_date: "2026-12-02" });
    expect(out.result.error).toMatch(/m3 does not mention/);
  });
  test("a credit carrying a different reference number is challenged once, then accepted with a stated reason", () => {
    const s = fresh();
    const first = runTool(s, "record_case", { ...base, reversal_ids: ["m4"], reversal_date: "2026-12-03" });
    expect(first.result.error).toMatch(/different reference/);
    const second = runTool(s, "record_case", { ...base, reversal_ids: ["m4"], reversal_date: "2026-12-03", reference_mismatch_reason: "bank re-keyed the reference" });
    expect(second.result.error).toBeUndefined();
  });
  test("one credit cannot reverse two different debits", () => {
    const s = fresh();
    runTool(s, "record_case", { ...base, debit_ids: ["m1"] });
    const out = runTool(s, "record_case", { ...base, debit_ids: ["m2"] });
    expect(out.result.error).toMatch(/same reference|already/);
  });
  test("a duplicate SMS with the same reference cannot become a second case", () => {
    const s = fresh();
    runTool(s, "record_case", { ...base, debit_ids: ["m1"] });
    const out = runTool(s, "record_case", { ...base, debit_ids: ["m2"], reversal_ids: [], reversal_date: null });
    expect(out.result.error).toMatch(/same reference/);
    expect(s.cases.length).toBe(1);
  });
  test("recording the same debit again replaces the earlier case", () => {
    const s = fresh();
    runTool(s, "record_case", base);
    runTool(s, "record_case", { ...base, reversal_ids: [], reversal_date: null });
    expect(s.cases.length).toBe(1);
    expect(s.cases[0].rupees).toBe(1400);
  });
  test("a reversal date without a reversal message is rejected", () => {
    const out = runTool(fresh(), "record_case", { ...base, reversal_ids: [] });
    expect(out.result.error).toMatch(/reversal_ids/);
  });
  test("a merchant dispute is recorded as refused with zero rupees", () => {
    const s = fresh();
    const out = runTool(s, "record_case", { kind: "merchant_dispute", debit_ids: ["m4"], reversal_ids: [], amount: 2499, reason: "Refund by the merchant for returned goods." });
    expect(out.result.error).toBeUndefined();
    expect(s.cases[0].verdict).toBe("refused");
    expect(s.cases[0].rupees).toBe(0);
  });
  test("an impossible date comes back as an error the model can read", () => {
    const out = runTool(fresh(), "record_case", { ...base, txn_date: "2026-11-31" });
    expect(out.result.error).toMatch(/real calendar date/);
  });
});

describe("ask_user", () => {
  test("a question whose answer cannot change the outcome is refused", () => {
    const s = fresh();
    const out = runTool(s, "ask_user", {
      question: "Was this a shop or a person?",
      about_ids: ["m1"],
      what_if: { txn_date: "2026-12-01", reversal_date: "2026-12-01", payment_type_a: "upi_p2p", payment_type_b: "upi_merchant" },
    });
    expect(out.pause).toBeFalsy();
    expect(out.result.no_need_to_ask).toBe(true);
  });
  test("a question that changes the outcome pauses the run", () => {
    const s = fresh();
    const out = runTool(s, "ask_user", {
      question: "Was this a shop or a person?",
      about_ids: ["m1"],
      what_if: { txn_date: "2026-12-01", reversal_date: "2026-12-04", payment_type_a: "upi_p2p", payment_type_b: "upi_merchant" },
    });
    expect(out.pause).toBe(true);
  });
  test("only one question is allowed per run", () => {
    const s = fresh();
    runTool(s, "ask_user", { question: "What date was the ATM withdrawal?", about_ids: ["m6"] });
    const out = runTool(s, "ask_user", { question: "And another?", about_ids: ["m6"] });
    expect(out.result.error).toMatch(/one question/);
  });
});

describe("finish", () => {
  test("finish is refused while messages are unaccounted for, and names them", () => {
    const s = fresh();
    runTool(s, "record_case", base);
    const out = runTool(s, "finish", { ignored: [{ id: "m5", reason: "OTP" }], summary: "x" });
    expect(out.result.error).toMatch(/m4/);
    expect(out.result.error).toMatch(/m6/);
    expect(out.done).toBeFalsy();
  });
  test("finish succeeds when every message is in a case or ignored", () => {
    const s = fresh();
    runTool(s, "record_case", base);
    runTool(s, "record_case", { kind: "failed_transaction", debit_ids: ["m6"], reversal_ids: [], amount: 800, payment_type: "atm", txn_date: "2026-12-02", reason: "Cash not dispensed." });
    const out = runTool(s, "finish", { ignored: [{ id: "m4", reason: "merchant refund" }, { id: "m5", reason: "OTP" }], summary: "done" });
    expect(out.done).toBe(true);
  });
});

describe("lookup_rule and compute_claim", () => {
  test("lookup_rule returns the quoted row", () => {
    const out = runTool(fresh(), "lookup_rule", { payment_type: "atm" });
    expect(out.result.tat_days).toBe(5);
    expect(String(out.result.quote)).toContain("T + 5");
  });
  test("compute_claim uses the session as-of date", () => {
    const out = runTool(fresh(), "compute_claim", { payment_type: "atm", txn_date: "2026-12-02", reversal_date: null });
    expect(out.result.rupees).toBe(1300);
  });
  test("an unknown tool name is an error, not a crash", () => {
    expect(runTool(fresh(), "wire_money", {}).result.error).toMatch(/Unknown tool/);
  });
});
