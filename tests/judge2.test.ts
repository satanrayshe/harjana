import { afterEach, describe, expect, test, vi } from "vitest";
import { geminiClient } from "@/lib/agent/gemini";
import { modelOfState, runAgent, type ModelClient } from "@/lib/agent/loop";
import type { AgentEvent, CaseRecord } from "@/lib/agent/types";
import { caseSentence } from "@/lib/client/describe";
import { computeClaim } from "@/lib/rules/compute";

afterEach(() => vi.unstubAllGlobals());

describe("a resumed run goes back to the model that asked the question", () => {
  test("the paused state records the model", async () => {
    const model: ModelClient = { async generate() { return { model: "model-b", parts: [{ functionCall: { name: "ask_user", args: { question: "Person or shop?", about_ids: ["m1"] } } }] }; } };
    const events: AgentEvent[] = [];
    await runAgent({ messages: [{ id: "m1", text: "Rs 500 debited to VPA [VPA_1] on 01-12-26. Txn failed." }], asOf: "2026-12-20" }, model, (e) => events.push(e));
    const q = events.at(-1)!;
    expect(q.t).toBe("question");
    if (q.t === "question") expect(modelOfState(q.state)).toBe("model-b");
    expect(modelOfState("junk")).toBeNull();
  });
  test("the client tries the preferred model first", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { urls.push(String(url)); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "hi" }] } }] }), { status: 200 }); }));
    const turn = await geminiClient({ apiKey: "k", models: ["model-a", "model-b"], prefer: "model-b" }).generate([]);
    expect(turn.model).toBe("model-b");
    expect(urls[0]).toContain("model-b");
  });
});

describe("a model that runs out of its daily quota part-way through a run", () => {
  test("is dropped for the next model instead of ending the run", async () => {
    let aCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const ok = new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "hi" }] } }] }), { status: 200 });
      if (!String(url).includes("model-a")) return ok;
      return ++aCalls === 1 ? ok : new Response(JSON.stringify({ error: { details: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] } }), { status: 429 });
    }));
    const client = geminiClient({ apiKey: "k", models: ["model-a", "model-b"] });
    expect((await client.generate([])).model).toBe("model-a");
    const t = Date.now();
    expect((await client.generate([])).model).toBe("model-b");
    expect(Date.now() - t).toBeLessThan(1000);
    expect((await client.generate([])).model).toBe("model-b");
    expect(aCalls).toBe(2);
  });
});

describe("the sentence on a claim card is built from the checked figures", () => {
  const base = { caseId: "c1", kind: "failed_transaction", debitIds: ["m1"], reversalIds: ["m2"], amount: 3000, reason: "reversed 3 days late", txnDate: "2026-12-17" } as unknown as CaseRecord;
  test("late return", () => {
    const result = computeClaim({ ruleId: "upi_p2p", txnDate: "2026-12-17", reversalDate: "2026-12-20", asOf: "2026-12-26" });
    const s = caseSentence({ ...base, verdict: "owed", rupees: result.rupees, result });
    expect(s).toBe("Debited 17 Dec 2026 and due back by 18 Dec 2026. It came back on 20 Dec 2026, 2 days late: ₹200.");
    expect(s).not.toContain("3 days");
  });
  test("still out", () => {
    const result = computeClaim({ ruleId: "atm", txnDate: "2026-12-14", reversalDate: null, asOf: "2026-12-26" });
    expect(caseSentence({ ...base, verdict: "owed", rupees: result.rupees, result })).toBe("Debited 14 Dec 2026 and due back by 19 Dec 2026. No return in these messages as of 26 Dec 2026: 7 days late so far, ₹700.");
  });
  test("on time", () => {
    const result = computeClaim({ ruleId: "imps", txnDate: "2026-12-18", reversalDate: "2026-12-19", asOf: "2026-12-26" });
    expect(caseSentence({ ...base, verdict: "not_owed", rupees: 0, result })).toBe("Debited 18 Dec 2026 and back on 19 Dec 2026, within the 19 Dec 2026 deadline. Nothing is owed.");
  });
  test("with no computed result the card has no code sentence", () => {
    expect(caseSentence({ ...base, verdict: "refused", rupees: 0, result: null } as unknown as CaseRecord)).toBeNull();
  });
});
