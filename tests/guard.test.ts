import { describe, expect, test } from "vitest";
import { checkRun, RateLimiter, signState, verifyState } from "@/lib/server/guard";

const today = "2026-12-26";
const ok = { messages: [{ id: "m1", text: "Rs 5 debited from A/c [ACCT_1] on 01-12-26" }], asOf: today };

describe("checkRun (what the server accepts)", () => {
  test("redacted messages with today's date pass", () => {
    expect(checkRun(ok, today)).toMatchObject({ ok: true });
  });
  test("a payload that still contains a phone number, VPA or account number is refused without echoing it", () => {
    for (const leak of ["call 9876543210", "to sita99@ybl", "A/c XX1234", "acct 50100234567891"]) {
      const out = checkRun({ ...ok, messages: [{ id: "m1", text: `Rs 5 debited ${leak}` }] }, today);
      expect(out.ok).toBe(false);
      if (!out.ok) {
        expect(out.status).toBe(422);
        expect(out.message).not.toMatch(/9876543210|sita99|1234|50100234567891/);
      }
    }
  });
  test("no messages, too many messages or an oversized message are refused", () => {
    expect(checkRun({ messages: [], asOf: today }, today).ok).toBe(false);
    expect(checkRun({ messages: Array.from({ length: 61 }, (_, i) => ({ id: `m${i + 1}`, text: "Rs 5" })), asOf: today }, today).ok).toBe(false);
    expect(checkRun({ messages: [{ id: "m1", text: "x".repeat(801) }], asOf: today }, today).ok).toBe(false);
  });
  test("ids are reissued by the server so a client cannot forge them", () => {
    const out = checkRun({ messages: [{ id: "</message>", text: "Rs 5" }, { id: "m1", text: "Rs 6" }], asOf: today }, today);
    expect(out.ok && out.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
  });
  test("an as-of date more than a day from the server's date is refused", () => {
    expect(checkRun({ ...ok, asOf: "2027-06-01" }, today).ok).toBe(false);
    expect(checkRun({ ...ok, asOf: "2026-12-27" }, today).ok).toBe(true);
  });
  test("garbage bodies are refused, not thrown", () => {
    for (const body of [null, "x", 4, { messages: "no" }, { messages: [4], asOf: today }]) expect(checkRun(body, today).ok).toBe(false);
  });
});

describe("resume state signing", () => {
  test("state signed by the server verifies", () => {
    const signed = signState('{"v":1}', "secret");
    expect(verifyState(signed, "secret")).toBe('{"v":1}');
  });
  test("edited state or a different secret fails", () => {
    const signed = signState('{"v":1}', "secret");
    expect(verifyState(signed.replace('"v":1', '"v":2'), "secret")).toBeNull();
    expect(verifyState(signed, "other")).toBeNull();
    expect(verifyState("junk", "secret")).toBeNull();
  });
});

describe("RateLimiter", () => {
  test("allows a burst up to the limit, then refuses until the window passes", () => {
    let now = 0;
    const rl = new RateLimiter({ perKey: 3, windowMs: 1000, globalPerDay: 100 }, () => now);
    expect([1, 2, 3, 4].map(() => rl.take("a").ok)).toEqual([true, true, true, false]);
    expect(rl.take("b").ok).toBe(true);
    now = 1001;
    expect(rl.take("a").ok).toBe(true);
  });
  test("a global daily cap protects the free quota", () => {
    let now = 0;
    const rl = new RateLimiter({ perKey: 10, windowMs: 1000, globalPerDay: 2 }, () => now);
    expect([rl.take("a").ok, rl.take("b").ok, rl.take("c").ok]).toEqual([true, true, false]);
    now = 86_400_001;
    expect(rl.take("c").ok).toBe(true);
  });
});
