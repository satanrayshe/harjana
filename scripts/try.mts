// Posts a built-in sample to a running Harjana server and prints the stream.
// Usage: npx tsx scripts/try.mts [baseUrl] [inbox|question]
import type { CaseRecord, Ignored } from "@/lib/agent/types";
import { splitMessages } from "@/lib/inbox";
import { redact } from "@/lib/privacy/redact";
import { buildSamples } from "@/lib/sample";

const base = process.argv[2] ?? "http://localhost:3000";
const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const sample = buildSamples(today).find((s) => s.id === (process.argv[3] ?? "inbox"))!;
const t0 = Date.now();
const res = await fetch(`${base}/api/agent`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: splitMessages(redact(sample.text).text), asOf: today }) });
console.log(res.status, res.headers.get("content-type"));
const dec = new TextDecoder();
for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
  for (const line of dec.decode(chunk).split("\n").filter(Boolean)) {
    const e = JSON.parse(line);
    const at = `${((Date.now() - t0) / 1000).toFixed(1)}s`;
    if (e.t === "step") console.log(at, `#${e.n} ${e.tool} ${e.ok ? "ok" : "REJECTED"} ${JSON.stringify(e.ok ? e.args : e.result).slice(0, 230)}`);
    else if (e.t === "done") console.log(at, "DONE", e.model, e.turns, "turns\n", e.cases.map((c: CaseRecord) => `${c.caseId} ${c.kind} ${c.verdict} Rs${c.rupees} ${c.debitIds}>${c.reversalIds} ${c.paymentType} ${c.bank}`).join("\n "), "\n ignored:", e.ignored.map((i: Ignored) => `${i.id}(${i.reason})`).join("; "), "\n", e.summary);
    else console.log(at, JSON.stringify({ ...e, state: e.state ? `${e.state.length} chars` : undefined }).slice(0, 400));
  }
}
