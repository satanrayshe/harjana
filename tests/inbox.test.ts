import { describe, expect, test } from "vitest";
import { parseCsv, splitMessages } from "@/lib/inbox";

describe("splitMessages", () => {
  test("one message per line when there are no blank lines", () => {
    expect(splitMessages("Rs 5 debited\nRs 5 credited\n").map((m) => m.text)).toEqual(["Rs 5 debited", "Rs 5 credited"]);
  });
  test("blank lines separate multi-line messages", () => {
    const out = splitMessages("Rs 5 debited\nRef 123\n\nRs 5 credited\n\n\n");
    expect(out.map((m) => m.text)).toEqual(["Rs 5 debited Ref 123", "Rs 5 credited"]);
    expect(out.map((m) => m.id)).toEqual(["m1", "m2"]);
  });
  test("empty or whitespace-only paste gives no messages", () => {
    expect(splitMessages(" \n\t\n")).toEqual([]);
  });
});

describe("parseCsv (bank statement export)", () => {
  test("each row becomes one message that keeps its column names", () => {
    const csv = 'Date,Narration,Debit,Credit\n01-12-2026,"UPI/SWIGGY, order",499.00,\n03-12-2026,REV-UPI/SWIGGY,,499.00\n';
    expect(parseCsv(csv).map((m) => m.text)).toEqual([
      "Date: 01-12-2026 | Narration: UPI/SWIGGY, order | Debit: 499.00",
      "Date: 03-12-2026 | Narration: REV-UPI/SWIGGY | Credit: 499.00",
    ]);
  });
  test("a file with no header row still yields rows", () => {
    expect(parseCsv("01-12-2026,ATM WDL,5000\n02-12-2026,ATM REV,5000").length).toBe(2);
  });
  test("quoted fields may contain quotes and commas", () => {
    expect(parseCsv('Date,Narration\n01-12-2026,"paid ""A, B"" shop"')[0].text).toContain('paid "A, B" shop');
  });
});
