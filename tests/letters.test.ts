import { describe, expect, test } from "vitest";
import { bankComplaint, escalationDates, followUpIcs, ombudsmanDraft, owedByBank } from "@/lib/letters";
import { newSession, runTool } from "@/lib/agent/tools";

const msgs = [
  { id: "m1", text: "Rs.2,499.00 debited from A/c [ACCT_1] on 01-12-26 to [VPA_1] SRI BALAJI MEDICAL STORES UPI Ref [REF_1]" },
  { id: "m2", text: "Rs 2499 credited to A/c [ACCT_1] on 10-12-26. Reversal of UPI Ref [REF_1]" },
  { id: "m3", text: "Rs 5,000 withdrawn at ATM on 05-12-26 from A/c [ACCT_1]. Cash not dispensed." },
  { id: "m4", text: "Rs 300 debited on 02-12-26 IMPS to [NAME_1] failed. Ref [REF_2]" },
  { id: "m5", text: "Rs 300 credited on 03-12-26 IMPS reversal Ref [REF_2]" },
];
function session() {
  const s = newSession(msgs, "2026-12-20");
  const f = { kind: "failed_transaction", bank: "HDFC Bank", reason: "r" };
  runTool(s, "record_case", { ...f, debit_ids: ["m1"], reversal_ids: ["m2"], amount: 2499, payment_type: "upi_merchant", party_evidence: "SRI BALAJI MEDICAL STORES", txn_date: "2026-12-01", reversal_date: "2026-12-10" });
  runTool(s, "record_case", { ...f, debit_ids: ["m3"], reversal_ids: [], amount: 5000, payment_type: "atm", txn_date: "2026-12-05" });
  runTool(s, "record_case", { ...f, debit_ids: ["m4"], reversal_ids: ["m5"], amount: 300, payment_type: "imps", txn_date: "2026-12-02", reversal_date: "2026-12-03" });
  return s;
}
const profile = { name: "Asha Rao", complaintDate: "2026-12-20" };

describe("bank complaint", () => {
  const s = session();
  const group = owedByBank(s.cases)[0];
  const letter = bankComplaint(group, msgs, s.asOf, profile);

  test("only cases with money owed go in the letter", () => {
    expect(group.cases.map((c) => c.debitIds[0])).toEqual(["m1", "m3"]);
    expect(letter).not.toContain("Rs 300");
  });
  test("the total is the sum of the code-computed amounts", () => {
    expect(group.total).toBe(1400);
    expect(letter).toContain("Rs 1,400");
  });
  test("each row shows the date, deadline, days late and amount", () => {
    expect(letter).toMatch(/1 Dec 2026.*6 Dec 2026.*10 Dec 2026.*4.*Rs 400/s);
  });
  test("an unreversed debit asks for the principal back and says the count is still running", () => {
    expect(letter).toMatch(/not yet returned/i);
    expect(letter).toMatch(/Rs 100 for each further day/);
    expect(letter).toContain("Rs 5,000");
  });
  test("the letter quotes the messages as evidence and cites the instrument in force on the transaction date", () => {
    expect(letter).toContain("Cash not dispensed.");
    expect(letter).toContain("DPSS.CO.PD No.629/02.01.014/2019-20");
    expect(letter).toContain("suo moto");
  });
  test("it is addressed to the bank and signed with the user's name", () => {
    expect(letter).toContain("HDFC Bank");
    expect(letter.trim().endsWith("Asha Rao")).toBe(true);
  });
});

describe("follow-up clock", () => {
  test("escalation opens 30 days after the complaint and closes 90 days after that", () => {
    expect(escalationDates("2026-12-20")).toEqual({ opens: "2027-01-19", closes: "2027-04-19" });
  });
  test("month-end and leap-year complaint dates roll over correctly", () => {
    expect(escalationDates("2028-01-30").opens).toBe("2028-02-29");
    expect(escalationDates("2027-01-30").opens).toBe("2027-03-01");
  });
  test("the .ics file has two all-day events on those dates with CRLF line ends", () => {
    const ics = followUpIcs("2026-12-20", "HDFC Bank", 1400);
    expect(ics).toContain("DTSTART;VALUE=DATE:20270119");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270419");
    expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(2);
    expect(ics.split("\r\n").length).toBeGreaterThan(10);
    expect(ics).not.toMatch(/[^\r]\n/);
  });
});

describe("ombudsman escalation draft", () => {
  test("it names the scheme, the complaint date, the earliest filing date and the amount", () => {
    const s = session();
    const d = ombudsmanDraft(owedByBank(s.cases)[0], s.asOf, profile);
    expect(d).toContain("Reserve Bank - Integrated Ombudsman Scheme, 2026");
    expect(d).toContain("20 Dec 2026");
    expect(d).toContain("19 Jan 2027");
    expect(d).toContain("Rs 1,400");
    expect(d).toContain("cms.rbi.org.in");
  });
});

describe(".ics escaping", () => {
  test("a bank name with line breaks or separators cannot add calendar lines", () => {
    const ics = followUpIcs("2026-12-20", "Evil Bank\r\nBEGIN:VEVENT\nSUMMARY:x;y,z", 100);
    expect(ics.split("\r\n").filter((l) => l === "BEGIN:VEVENT").length).toBe(2);
    expect(ics.split("\r\n").every((l) => !l.includes("\n") && !l.includes("\r"))).toBe(true);
    expect(ics).toContain(String.raw`x\;y\,z`);
  });
});
