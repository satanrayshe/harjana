import { describe, expect, test } from "vitest";
import { datesIn } from "@/lib/rules/dates";
import { newSession, runTool } from "@/lib/agent/tools";

describe("datesIn reads the dates banks actually write", () => {
  const asOf = "2026-12-20";
  test("day-first numeric dates with two or four digit years", () => {
    expect(datesIn("debited on 03-12-26 and 04/12/2026 and 05.12.2026", asOf)).toEqual(["2026-12-03", "2026-12-04", "2026-12-05"]);
  });
  test("ISO dates", () => {
    expect(datesIn("posted 2026-08-21 05:20", asOf)).toEqual(["2026-08-21"]);
  });
  test("month names, spaced, hyphenated or run together", () => {
    expect(datesIn("on 05-Dec-26, 6 Dec 2026, 07DEC26 and 08-Dec-2026", asOf)).toEqual(["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"]);
  });
  test("a date with no year takes the latest year that is not after the run date", () => {
    expect(datesIn("on 28 Dec", "2027-01-03")).toEqual(["2026-12-28"]);
    expect(datesIn("on 02-Jan", "2027-01-03")).toEqual(["2027-01-02"]);
  });
  test("29 February only exists in a leap year", () => {
    expect(datesIn("29-02-24", asOf)).toEqual(["2024-02-29"]);
    expect(datesIn("29-02-26", asOf)).toEqual([]);
  });
  test("amounts, times and tokens are not dates", () => {
    expect(datesIn("Rs.2,499.00 at 05:20:26 Ref [REF_1] A/c [ACCT_12] bal 12,040.50", asOf)).toEqual([]);
  });
});

describe("record_case checks dates against the messages", () => {
  const msgs = [
    { id: "m1", text: "Rs 800 debited at ATM on 02-12-26, cash not dispensed. A/c [ACCT_1]" },
    { id: "m2", text: "Rs 800 credited on 15-12-26, reversal of failed ATM txn. A/c [ACCT_1]" },
    { id: "m3", text: "Rs 450 debited from A/c [ACCT_1] to [VPA_1]. UPI txn failed, amount will be reversed." },
  ];
  const atm = { kind: "failed_transaction", debit_ids: ["m1"], reversal_ids: ["m2"], amount: 800, payment_type: "atm", reason: "Cash not dispensed." };

  test("a transaction date read month-first is rejected, and the error lists the dates in the message", () => {
    const out = runTool(newSession(msgs, "2026-12-20"), "record_case", { ...atm, txn_date: "2026-02-12", reversal_date: "2026-12-15" });
    expect(out.result.error).toMatch(/2026-12-02/);
  });
  test("a reversal date that is not in the reversal message is rejected", () => {
    const out = runTool(newSession(msgs, "2026-12-20"), "record_case", { ...atm, txn_date: "2026-12-02", reversal_date: "2026-12-05" });
    expect(out.result.error).toMatch(/2026-12-15/);
  });
  test("the dates written in the messages are accepted", () => {
    const out = runTool(newSession(msgs, "2026-12-20"), "record_case", { ...atm, txn_date: "2026-12-02", reversal_date: "2026-12-15" });
    expect(out.result.error).toBeUndefined();
    expect(out.result.rupees).toBe(800);
  });
  test("a date cannot be invented for a message that has none", () => {
    const s = newSession(msgs, "2026-12-20");
    const out = runTool(s, "record_case", { kind: "failed_transaction", debit_ids: ["m3"], reversal_ids: [], amount: 450, payment_type: "upi_p2p", txn_date: "2026-12-10", reason: "Failed." });
    expect(out.result.error).toMatch(/no date/i);
  });
  test("after the user has been asked, their date is accepted for a message that has none", () => {
    const s = newSession(msgs, "2026-12-20");
    runTool(s, "ask_user", { question: "On what date was Rs 450 debited?", about_ids: ["m3"] });
    s.answered = true;
    const out = runTool(s, "record_case", { kind: "failed_transaction", debit_ids: ["m3"], reversal_ids: [], amount: 450, payment_type: "upi_p2p", txn_date: "2026-12-10", reason: "User says 10 Dec." });
    expect(out.result.error).toBeUndefined();
  });
});
