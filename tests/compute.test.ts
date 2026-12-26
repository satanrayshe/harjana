import { describe, expect, test } from "vitest";
import { computeClaim, addDays, isRealDate } from "@/lib/rules/compute";
import { RULES, citationFor } from "@/lib/rules/table";

describe("Table 1 as data", () => {
  test("UPI to a person is T+1 and UPI to a merchant is T+5", () => {
    expect(RULES.upi_p2p.tatDays).toBe(1);
    expect(RULES.upi_merchant.tatDays).toBe(5);
  });
  test("ATM, PoS, online card and AePS are T+5; IMPS, card-to-card, APBS, NACH and on-us wallet are T+1", () => {
    for (const id of ["atm", "card_pos", "card_online", "aeps"] as const) expect(RULES[id].tatDays).toBe(5);
    for (const id of ["imps", "card_to_card", "apbs", "nach", "wallet_onus"] as const) expect(RULES[id].tatDays).toBe(1);
  });
  test("every row pays Rs 100 per day and quotes the Directions", () => {
    for (const r of Object.values(RULES)) {
      expect(r.perDayRupees).toBe(100);
      expect(r.quote.length).toBeGreaterThan(20);
    }
  });
  test("transactions before 24 Dec 2026 cite the 2019 circular, later ones the 2026 Directions", () => {
    expect(citationFor("2026-12-23").short).toContain("2019");
    expect(citationFor("2026-12-24").short).toContain("2026");
  });
});

describe("date helpers", () => {
  test("addDays crosses a month end", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
  });
  test("addDays handles a leap day", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
  test("isRealDate rejects 29 Feb in a non-leap year and 31 Nov", () => {
    expect(isRealDate("2027-02-29")).toBe(false);
    expect(isRealDate("2026-11-31")).toBe(false);
    expect(isRealDate("2028-02-29")).toBe(true);
    expect(isRealDate("12-03-2026")).toBe(false);
  });
});

describe("computeClaim", () => {
  const asOf = "2026-12-20";
  test("reversal on the deadline day owes nothing", () => {
    const r = computeClaim({ txnDate: "2026-12-01", ruleId: "upi_merchant", reversalDate: "2026-12-06", asOf });
    expect(r.deadline).toBe("2026-12-06");
    expect(r.status).toBe("reversed_on_time");
    expect(r.daysLate).toBe(0);
    expect(r.rupees).toBe(0);
  });
  test("reversal one day after the deadline owes Rs 100", () => {
    const r = computeClaim({ txnDate: "2026-12-01", ruleId: "upi_merchant", reversalDate: "2026-12-07", asOf });
    expect(r.status).toBe("reversed_late");
    expect(r.daysLate).toBe(1);
    expect(r.rupees).toBe(100);
  });
  test("the same dates under T+1 owe five days", () => {
    const r = computeClaim({ txnDate: "2026-12-01", ruleId: "upi_p2p", reversalDate: "2026-12-07", asOf });
    expect(r.deadline).toBe("2026-12-02");
    expect(r.daysLate).toBe(5);
    expect(r.rupees).toBe(500);
  });
  test("no reversal yet and past the deadline keeps running to the as-of date", () => {
    const r = computeClaim({ txnDate: "2026-12-01", ruleId: "atm", reversalDate: null, asOf });
    expect(r.status).toBe("not_reversed_overdue");
    expect(r.daysLate).toBe(14);
    expect(r.rupees).toBe(1400);
    expect(r.running).toBe(true);
  });
  test("no reversal yet but still inside the window owes nothing yet", () => {
    const r = computeClaim({ txnDate: "2026-12-17", ruleId: "atm", reversalDate: null, asOf });
    expect(r.status).toBe("not_reversed_within_window");
    expect(r.rupees).toBe(0);
    expect(r.running).toBe(false);
  });
  test("month-end: IMPS on 31 Jan reversed 2 Feb is one day late", () => {
    const r = computeClaim({ txnDate: "2026-01-31", ruleId: "imps", reversalDate: "2026-02-02", asOf });
    expect(r.deadline).toBe("2026-02-01");
    expect(r.daysLate).toBe(1);
  });
  test("leap year: ATM on 24 Feb 2028 has its deadline on 29 Feb", () => {
    const r = computeClaim({ txnDate: "2028-02-24", ruleId: "atm", reversalDate: "2028-03-01", asOf: "2028-03-10" });
    expect(r.deadline).toBe("2028-02-29");
    expect(r.daysLate).toBe(1);
  });
  test("a reversal dated before the transaction is rejected", () => {
    expect(() => computeClaim({ txnDate: "2026-12-05", ruleId: "imps", reversalDate: "2026-12-04", asOf })).toThrow(/before/);
  });
  test("an impossible date is rejected", () => {
    expect(() => computeClaim({ txnDate: "2026-02-30", ruleId: "imps", reversalDate: null, asOf })).toThrow(/real calendar date/);
  });
  test("a transaction before the framework began on 15 Oct 2019 is rejected", () => {
    expect(() => computeClaim({ txnDate: "2019-10-14", ruleId: "imps", reversalDate: null, asOf })).toThrow(/15 October 2019/);
  });
  test("a transaction dated after the as-of date is rejected", () => {
    expect(() => computeClaim({ txnDate: "2026-12-25", ruleId: "imps", reversalDate: null, asOf })).toThrow(/after/);
  });
});
