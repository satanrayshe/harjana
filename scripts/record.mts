// Captures one real run of the sample inbox for the "recorded run" fallback
// that the page shows, clearly labelled, when the free model quota is used up.
// Usage: npx tsx scripts/record.mts [baseUrl]
import { writeFileSync } from "node:fs";
import type { AgentEvent } from "@/lib/agent/types";
import { todayInIndia } from "@/lib/format";
import { prepareInbox } from "@/lib/inbox";
import { buildSamples } from "@/lib/sample";

const base = process.argv[2] ?? "http://localhost:3000";
const today = todayInIndia();
const sample = buildSamples(today)[0];
const res = await fetch(`${base}/api/agent`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: prepareInbox(sample.text).messages, asOf: today }) });
if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
const events = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l) as AgentEvent);
const end = events.at(-1);
if (end?.t !== "done") throw new Error(`Run did not finish: ${JSON.stringify(end)}`);
writeFileSync(new URL("../public/recorded-run.json", import.meta.url), `${JSON.stringify({ recordedOn: today, asOf: today, model: end.model, text: sample.text, events }, null, 1)}\n`);
console.log(`Recorded ${events.length} events from ${end.model}: ${end.cases.map((c) => `${c.verdict} ${c.rupees}`).join(", ")}`);
