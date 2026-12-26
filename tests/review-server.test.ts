import { afterEach, describe, expect, test, vi } from "vitest";
import { geminiClient } from "@/lib/agent/gemini";
import { checkRun, RateLimiter } from "@/lib/server/guard";

const msg = { messages: [{ id: "m1", text: "Rs 5 debited from A/c [ACCT_1] on 01-12-26" }] };

describe("run date", () => {
  test("tomorrow's date is refused: it would add a day of compensation to every open claim", () => {
    expect(checkRun({ ...msg, asOf: "2026-12-27" }, "2026-12-26").ok).toBe(false);
  });
  test("yesterday is accepted (a page left open across midnight)", () => {
    expect(checkRun({ ...msg, asOf: "2026-12-25" }, "2026-12-26").ok).toBe(true);
  });
});

describe("one caller cannot use up the day", () => {
  test("a per-caller daily cap sits below the global one", () => {
    let now = 0;
    const rl = new RateLimiter({ perKey: 100, windowMs: 1000, globalPerDay: 50, perKeyPerDay: 3 }, () => now);
    const out = [1, 2, 3, 4].map(() => { now += 2000; return rl.take("a"); });
    expect(out.map((o) => o.ok)).toEqual([true, true, true, false]);
    expect(rl.take("b").ok).toBe(true);
    now += 86_400_001;
    expect(rl.take("a").ok).toBe(true);
  });
});

describe("model client", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  test("a reply the model itself got wrong is an empty turn, not a provider outage", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ candidates: [{ finishReason: "MALFORMED_FUNCTION_CALL" }] })));
    const turn = await geminiClient({ apiKey: "k", models: ["m"] }).generate([]);
    expect(turn.parts.some((p) => p.functionCall)).toBe(false);
  });
  test("a first model that is slow to answer is skipped for the next one", async () => {
    const fetchMock = vi.fn(async (url: string, init: { signal: AbortSignal }) => {
      if (String(url).includes("slow-model")) return new Promise<Response>((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      return reply({ candidates: [{ content: { parts: [{ text: "hi" }] } }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const t = Date.now();
    const turn = await geminiClient({ apiKey: "k", models: ["slow-model", "quick-model"], firstTimeoutMs: 150 }).generate([]);
    expect(turn.model).toBe("quick-model");
    expect(Date.now() - t).toBeLessThan(2000);
  });
  test("past the deadline it stops instead of retrying", async () => {
    const fetchMock = vi.fn(async () => reply({}, 503));
    vi.stubGlobal("fetch", fetchMock);
    await expect(geminiClient({ apiKey: "k", models: ["m"], deadline: Date.now() - 1 }).generate([])).rejects.toMatchObject({ code: "busy" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
