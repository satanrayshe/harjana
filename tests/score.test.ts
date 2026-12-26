import { describe, expect, test } from "vitest";
import { grade, type KeyEntry, type RunRecord } from "@/evals/score";

const key: KeyEntry = { owed: [{ debitAny: ["m1", "m2"], reversalAny: ["m4"], rupees: 800 }], mustAsk: false, answer: null, totalRupees: 800 };
const run = (over: Partial<RunRecord> = {}): RunRecord => ({ asked: false, error: null, claims: [{ debitIds: ["m1"], reversalIds: ["m4"], rupees: 800 }], ...over });

describe("grade", () => {
  test("the exact claim passes", () => {
    expect(grade(run(), key)).toMatchObject({ pass: true, overclaim: false });
  });
  test("the right amount from the wrong reversal message fails", () => {
    expect(grade(run({ claims: [{ debitIds: ["m1"], reversalIds: ["m3"], rupees: 800 }] }), key).pass).toBe(false);
  });
  test("a wrong amount fails and a larger one is an over-claim", () => {
    expect(grade(run({ claims: [{ debitIds: ["m1"], reversalIds: ["m4"], rupees: 300 }] }), key)).toMatchObject({ pass: false, overclaim: false });
    expect(grade(run({ claims: [{ debitIds: ["m1"], reversalIds: ["m4"], rupees: 900 }] }), key)).toMatchObject({ pass: false, overclaim: true });
  });
  test("an extra claim fails even when the expected one is present", () => {
    const g = grade(run({ claims: [...run().claims, { debitIds: ["m5"], reversalIds: [], rupees: 100 }] }), key);
    expect(g).toMatchObject({ pass: false, overclaim: true });
  });
  test("a missing claim fails", () => {
    expect(grade(run({ claims: [] }), key).pass).toBe(false);
  });
  test("citing a reversal when the key says the money never came back fails", () => {
    const k: KeyEntry = { owed: [{ debitAny: ["m1"], reversalAny: [], rupees: 1300 }], mustAsk: false, answer: null, totalRupees: 1300 };
    expect(grade(run({ claims: [{ debitIds: ["m1"], reversalIds: ["m2"], rupees: 1300 }] }), k).pass).toBe(false);
    expect(grade(run({ claims: [{ debitIds: ["m1"], reversalIds: [], rupees: 1300 }] }), k).pass).toBe(true);
  });
  test("asking when nothing is missing fails, and so does not asking when something is", () => {
    expect(grade(run({ asked: true }), key).pass).toBe(false);
    expect(grade(run(), { ...key, mustAsk: true }).pass).toBe(false);
    expect(grade(run({ asked: true }), { ...key, mustAsk: true }).pass).toBe(true);
  });
  test("a run that ended in an error fails", () => {
    expect(grade(run({ error: "quota" }), key).pass).toBe(false);
  });
  test("an empty key passes only with no claims", () => {
    const k: KeyEntry = { owed: [], mustAsk: false, answer: null, totalRupees: 0 };
    expect(grade(run({ claims: [] }), k).pass).toBe(true);
    expect(grade(run(), k)).toMatchObject({ pass: false, overclaim: true });
  });
});
