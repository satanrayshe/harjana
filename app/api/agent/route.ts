import { createHash } from "node:crypto";
import { geminiClient, ModelError } from "@/lib/agent/gemini";
import { modelOfState, resumeAgent, runAgent, type ModelClient } from "@/lib/agent/loop";
import type { AgentEvent } from "@/lib/agent/types";
import { todayInIndia } from "@/lib/format";
import { checkRun, leakRefusal, LIMITS, RateLimiter, signState, verifyState } from "@/lib/server/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Nothing is written to disk or to a database, and message text is never logged.
const limiter = new RateLimiter({ perKey: 8, windowMs: 10 * 60_000, globalPerDay: 300, perKeyPerDay: 40 });

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

export async function POST(req: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json({ code: "internal", message: "The server has no model key configured." }, 503);

  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > 700_000) return json({ code: "bad_input", message: "Request too large." }, 413);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ code: "bad_input", message: "Send JSON." }, 400);
  }

  const secret = process.env.STATE_SECRET ?? createHash("sha256").update(`harjana-state:${apiKey}`).digest("hex");
  const resume = body && typeof body === "object" && "state" in body ? (body as { state: unknown; answer: unknown }) : null;
  let start: (emit: (e: AgentEvent) => void) => Promise<void>;
  let prefer: string | undefined;
  const client = () => geminiClient({ apiKey, prefer, deadline: Date.now() + 95_000, models: process.env.GEMINI_MODELS?.split(",").map((m) => m.trim()).filter(Boolean) });
  // If the browser goes away, stop spending model calls on a run nobody will read.
  let gemini: ModelClient | undefined;
  const model: ModelClient = {
    generate(contents) {
      if (req.signal.aborted) throw new ModelError("busy", "client disconnected");
      return (gemini ??= client()).generate(contents);
    },
  };

  if (resume) {
    const answer = typeof resume.answer === "string" ? resume.answer.trim() : "";
    if (!answer || answer.length > LIMITS.answerChars) return json({ code: "bad_input", message: `Answer in up to ${LIMITS.answerChars} characters.` }, 400);
    const leak = leakRefusal([answer]);
    if (leak) return json({ code: leak.code, message: leak.message }, leak.status);
    const state = typeof resume.state === "string" ? verifyState(resume.state, secret) : null;
    if (!state) return json({ code: "bad_input", message: "This run cannot be resumed. Start again from your messages." }, 400);
    prefer = modelOfState(state) ?? undefined;
    start = (emit) => resumeAgent(state, answer, model, emit);
  } else {
    const checked = checkRun(body, todayInIndia());
    if (!checked.ok) return json({ code: checked.code, message: checked.message }, checked.status);
    start = (emit) => runAgent({ messages: checked.messages, asOf: checked.asOf }, model, emit);
  }

  // Vercel sets these itself; a client cannot forge them. Only a short hash is kept, in memory.
  const ip = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  const caller = createHash("sha256").update(ip.trim()).digest("hex").slice(0, 16);
  const allowed = limiter.take(caller);
  if (!allowed.ok) {
    const message =
      allowed.reason === "global"
        ? "Harjana runs on a free model quota and today's share is used up. The recorded run below shows the same agent on the sample inbox."
        : `Too many runs from this connection. Try again in ${Math.ceil(allowed.retryAfterS / 60)} min.`;
    return json({ code: "quota", message }, 429, { "retry-after": String(allowed.retryAfterS) });
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (e: AgentEvent) => {
        const out = e.t === "question" ? { ...e, state: signState(e.state, secret) } : e;
        try {
          controller.enqueue(enc.encode(`${JSON.stringify(out)}\n`));
        } catch {
          /* the reader has gone; nothing to send to */
        }
      };
      try {
        await start(emit);
      } catch {
        emit({ t: "error", code: "internal", message: "The run stopped on an unexpected error. Nothing was stored." });
      }
      try {
        controller.close();
      } catch {
        /* already closed by a disconnect */
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
