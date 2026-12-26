import { SYSTEM_PROMPT } from "./prompt";
import { TOOL_DECLARATIONS } from "./tools";
import type { Content, ModelClient, ModelTurn, Part } from "./loop";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
// Two small, fast models. A run is 4 to 8 short turns, and the checks in tools.ts hold the model to the evidence.
// The first has the roomier free per-minute limit. The next takes over if the one before is out of quota when a run
// starts; each model has its own free daily allowance, so the third keeps the page working on a busy day.
export const DEFAULT_MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3-flash-preview"];

export class ModelError extends Error {
  constructor(public code: "quota" | "busy" | "internal", message: string) {
    super(message);
  }
}

export interface GeminiOptions {
  apiKey: string;
  models?: string[];
  /** Tried first: the model a paused run was on. */
  prefer?: string;
  timeoutMs?: number;
  /** Timeout while the run is still choosing a model: a slow first choice is dropped for the next one. */
  firstTimeoutMs?: number;
  /** Set false for the no-tools baseline. */
  tools?: boolean;
  system?: string;
  temperature?: number;
  /** Ask for a JSON reply (used by the no-tools baseline). */
  json?: boolean;
  /** Epoch ms after which no new call or retry is started, so a run ends cleanly before the platform cuts it off. */
  deadline?: number;
}

async function callOnce(model: string, contents: Content[], o: GeminiOptions): Promise<Part[]> {
  const useTools = o.tools !== false;
  const body = {
    systemInstruction: { parts: [{ text: o.system ?? SYSTEM_PROMPT }] },
    contents,
    ...(useTools ? { tools: [{ functionDeclarations: TOOL_DECLARATIONS }], toolConfig: { functionCallingConfig: { mode: "ANY" } } } : {}),
    generationConfig: { temperature: o.temperature ?? 0.2, maxOutputTokens: 8192, ...(o.json ? { responseMimeType: "application/json" } : {}) },
  };
  let res: Response;
  try {
    res = await fetch(`${BASE}/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": o.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(Math.max(1000, Math.min(o.timeoutMs ?? 25_000, (o.deadline ?? Infinity) - Date.now()))),
    });
  } catch {
    throw new ModelError("busy", `${model}: no response in time`);
  }
  if (res.status === 429) {
    // Which limit was hit (per minute or per day) is useful to operators; it holds no user data.
    const which = (await res.text().catch(() => "")).match(/"quotaId":\s*"([^"]+)"/)?.[1] ?? "unspecified";
    throw new ModelError("quota", `${model}: quota (${which})`);
  }
  if (res.status >= 500) throw new ModelError("busy", `${model}: ${res.status}`);
  if (!res.ok) throw new ModelError("internal", `${model}: HTTP ${res.status}`);
  const json = (await res.json()) as { candidates?: { content?: { parts?: Part[] } }[] };
  // A 200 with nothing in it is the model's own doing (a malformed tool call, a blocked reply), not an outage.
  // It counts as a turn that did nothing, so it is never retried away.
  const parts = json.candidates?.[0]?.content?.parts;
  return parts?.length ? parts : [{ text: "" }];
}

/**
 * Tries each model in order until one answers, then stays on it for the rest
 * of the request. A run resumed after a question asks for the same model
 * first and moves to the next only if that one is out of quota. Overload and per-minute quota errors get short waits and
 * another try before the run gives up.
 */
export function geminiClient(o: GeminiOptions): ModelClient {
  const listed = [...(o.models ?? DEFAULT_MODELS)];
  const models = o.prefer && listed.includes(o.prefer) ? [o.prefer, ...listed.filter((m) => m !== o.prefer)] : listed;
  let pinned: string | null = null;
  // Models that have said their free allowance for the day is gone.
  const spent = new Set<string>();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return {
    async generate(contents: Content[]): Promise<ModelTurn> {
      let last: ModelError = new ModelError("internal", "no model configured");
      const waits = pinned ? [1500, 5000, 9000] : [1200];
      const outOfTime = () => o.deadline !== undefined && Date.now() >= o.deadline;
      for (let attempt = 0; attempt <= waits.length; attempt++) {
        if (outOfTime()) throw new ModelError("busy", "out of time");
        let moveOn = false;
        for (const model of (pinned ? [pinned] : models).filter((m) => !spent.has(m))) {
          try {
            const more = models.length > 1 && model !== models.at(-1);
            const parts = await callOnce(model, contents, pinned || !more ? o : { ...o, timeoutMs: o.firstTimeoutMs ?? 8000 });
            pinned = model;
            return { model, parts };
          } catch (e) {
            last = e instanceof ModelError ? e : new ModelError("internal", "unexpected");
            if (last.code === "internal") throw last;
            if (last.code === "quota" && /PerDay/.test(last.message)) {
              spent.add(model);
              if (pinned === model) {
                pinned = null;
                moveOn = spent.size < models.length;
              }
            }
          }
        }
        if (moveOn) {
          attempt--;
          continue;
        }
        if (attempt < waits.length && !outOfTime()) await sleep(waits[attempt]);
      }
      throw last;
    },
  };
}
