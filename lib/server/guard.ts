import { createHmac, timingSafeEqual } from "node:crypto";
import type { Msg } from "@/lib/agent/types";
import { daysBetween, isRealDate } from "@/lib/rules/compute";
import { findLeaks } from "@/lib/privacy/redact";

import { LIMITS } from "@/lib/limits";

export { LIMITS };

type Refusal = { ok: false; status: number; code: "bad_input" | "leak"; message: string };
type Accepted = { ok: true; messages: Msg[]; asOf: string };

const refuse = (message: string, status = 400, code: Refusal["code"] = "bad_input"): Refusal => ({ ok: false, status, code, message });

export function leakRefusal(texts: string[]): Refusal | null {
  const leaks = findLeaks(texts.join("\n"));
  if (leaks.length === 0) return null;
  const what = leaks.map((l) => `${l.count} ${l.kind.replace("_", " ")}`).join(", ");
  return refuse(`Refused: the text still contains personal details (${what}). Nothing was sent to the model. Redaction runs in your browser; reload the page and try again.`, 422, "leak");
}

/** Validates a new run. The server trusts nothing: ids are reissued, sizes capped, leaks refused. */
export function checkRun(body: unknown, today: string): Accepted | Refusal {
  if (!body || typeof body !== "object") return refuse("Send JSON with messages and asOf.");
  const { messages, asOf } = body as { messages?: unknown; asOf?: unknown };
  if (!Array.isArray(messages) || messages.length === 0) return refuse("There are no messages to read.");
  if (messages.length > LIMITS.messages) return refuse(`That is ${messages.length} messages. The limit is ${LIMITS.messages} per run; paste the ones around the failed payment.`);
  const texts: string[] = [];
  for (const m of messages) {
    const text = (m as { text?: unknown })?.text;
    if (typeof text !== "string" || !text.trim()) return refuse("Each message needs text.");
    if (text.length > LIMITS.charsPerMessage) return refuse(`One message is longer than ${LIMITS.charsPerMessage} characters. Put a blank line between messages.`);
    texts.push(text.trim());
  }
  if (texts.join("").length > LIMITS.totalChars) return refuse("That is too much text for one run.");
  if (typeof asOf !== "string" || !isRealDate(asOf) || !["0", "1"].includes(String(daysBetween(asOf, today)))) return refuse("The run date must be today's date.");
  const leak = leakRefusal(texts);
  if (leak) return leak;
  return { ok: true, messages: texts.map((text, i) => ({ id: `m${i + 1}`, text })), asOf };
}

const mac = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");

/** The paused run travels through the browser; the signature stops it being edited there. */
export function signState(payload: string, secret: string): string {
  return `${mac(payload, secret)}.${payload}`;
}

export function verifyState(signed: string, secret: string): string | null {
  const dot = signed.indexOf(".");
  if (dot < 1) return null;
  const given = Buffer.from(signed.slice(0, dot));
  const payload = signed.slice(dot + 1);
  const want = Buffer.from(mac(payload, secret));
  return given.length === want.length && timingSafeEqual(given, want) ? payload : null;
}

export interface RateOptions {
  perKey: number;
  windowMs: number;
  globalPerDay: number;
  /** Runs one caller may start in a day; keep it well below globalPerDay. */
  perKeyPerDay?: number;
}

/** In memory only: counts per caller, no message content, gone when the instance recycles. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  private day = { start: 0, count: 0 };
  private dayByKey = new Map<string, number>();
  constructor(private o: RateOptions, private now: () => number = Date.now) {}

  take(key: string): { ok: true } | { ok: false; reason: "caller" | "global"; retryAfterS: number } {
    const t = this.now();
    if (t - this.day.start >= 86_400_000) {
      this.day = { start: t, count: 0 };
      this.dayByKey.clear();
    }
    const dayEndsInS = Math.ceil((this.day.start + 86_400_000 - t) / 1000);
    if ((this.dayByKey.get(key) ?? 0) >= (this.o.perKeyPerDay ?? Infinity)) return { ok: false, reason: "caller", retryAfterS: dayEndsInS };
    if (this.day.count >= this.o.globalPerDay) return { ok: false, reason: "global", retryAfterS: Math.ceil((this.day.start + 86_400_000 - t) / 1000) };
    const recent = (this.hits.get(key) ?? []).filter((h) => t - h < this.o.windowMs);
    if (recent.length >= this.o.perKey) {
      this.hits.set(key, recent);
      return { ok: false, reason: "caller", retryAfterS: Math.ceil((recent[0] + this.o.windowMs - t) / 1000) };
    }
    recent.push(t);
    this.hits.set(key, recent);
    this.day.count += 1;
    this.dayByKey.set(key, (this.dayByKey.get(key) ?? 0) + 1);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (v.every((h) => t - h >= this.o.windowMs)) this.hits.delete(k);
    return { ok: true };
  }
}
