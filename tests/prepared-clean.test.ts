import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { prepareInbox } from "@/lib/inbox";
import { findLeaks } from "@/lib/privacy/redact";
import { buildSamples } from "@/lib/sample";

// The server refuses anything findLeaks flags, so whatever the browser prepares must come out clean.
// If the two ever disagree, a real user's run is refused.
interface Inbox { id: string; messages?: string[]; csv?: string }
const load = (f: string) => JSON.parse(readFileSync(new URL(`../evals/${f}`, import.meta.url), "utf8")) as Inbox[];
const leaksOf = (i: Inbox) => (i.csv ? prepareInbox(i.csv, "csv") : prepareInbox(i.messages!.join("\n\n"))).messages.flatMap((m) => findLeaks(m.text));

describe("what the browser prepares passes the server's leak check", () => {
  test("a bare reference number in a CSV column is hidden", () => {
    const p = prepareInbox("Txn Date,Description,Reference,Withdrawal,Deposit\n03/12/2026,ATM WDL FAILED,633700030049,4000.00,\n", "csv");
    expect(p.messages.flatMap((m) => findLeaks(m.text))).toEqual([]);
    expect(p.counts.REF).toBe(1);
    expect(p.messages[0].text).toContain("4000.00");
  });
  test.each([...load("inboxes.json"), ...load("holdout-inboxes.json")].map((i) => [i.id, i] as const))("eval inbox %s", (_id, inbox) => {
    expect(leaksOf(inbox)).toEqual([]);
  });
  test("both built-in samples", () => {
    for (const s of Object.values(buildSamples("2026-12-26"))) expect(prepareInbox(s.text).messages.flatMap((m) => findLeaks(m.text))).toEqual([]);
  });
});
