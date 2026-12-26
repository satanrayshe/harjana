import { SYSTEM_PROMPT } from "./prompt";
import { TOOL_DECLARATIONS } from "./tools";
import type { Content, ModelClient, ModelTurn, Part } from "./loop";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
// Fast model first: a run is 4 to 8 short turns, and the checks in tools.ts hold the model to the evidence.
export const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"];

export class ModelError extends Error {
  constructor(public code: "quota" | "busy" | "internal", message: string) {
    super(message);
  }
}

export interface GeminiOptions {
  apiKey: string;
  models?: string[];
  timeoutMs?: number;
  /** Set false for the no-tools baseline. */
  tools?: boolean;
  system?: string;
  temperature?: number;
  /** Ask for a JSON reply (used by the no-tools baseline). */
  json?: boolean;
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
      signal: AbortSignal.timeout(o.timeoutMs ?? 30_000),
    });
  } catch {
    throw new ModelError("busy", `${model}: no response in time`);
  }
  if (res.status === 429) throw new ModelError("quota", `${model}: quota`);
  if (res.status >= 500) throw new ModelError("busy", `${model}: ${res.status}`);
  if (!res.ok) throw new ModelError("internal", `${model}: HTTP ${res.status}`);
  const json = (await res.json()) as { candidates?: { content?: { parts?: Part[] } }[] };
  const parts = json.candidates?.[0]?.content?.parts;
  if (!parts?.length) throw new ModelError("busy", `${model}: empty reply`);
  return parts;
}

/**
 * Tries each model in order. A model that is out of quota or overloaded is
 * skipped for the rest of the run so a multi-turn conversation stays on one
 * model once it has started (thought signatures are tied to the model).
 */
export function geminiClient(o: GeminiOptions): ModelClient {
  const models = [...(o.models ?? DEFAULT_MODELS)];
  let pinned: string | null = null;
  return {
    async generate(contents: Content[]): Promise<ModelTurn> {
      let last: ModelError = new ModelError("internal", "no model configured");
      const order = pinned ? [pinned] : models;
      for (const model of order) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const parts = await callOnce(model, contents, o);
            pinned = model;
            return { model, parts };
          } catch (e) {
            last = e instanceof ModelError ? e : new ModelError("internal", "unexpected");
            if (last.code !== "busy") break;
            await new Promise((r) => setTimeout(r, 1200));
          }
        }
      }
      throw last;
    },
  };
}
