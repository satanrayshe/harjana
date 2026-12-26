// Runs the agent once on a tiny synthetic inbox and prints each step.
// Usage: GEMINI_API_KEY=... npx tsx scripts/smoke.mts [model]
import { geminiClient } from "@/lib/agent/gemini";
import { runAgent } from "@/lib/agent/loop";

const key = process.env.GEMINI_API_KEY;
if (!key) throw new Error("Set GEMINI_API_KEY");
const messages = [
  "Rs.2,499.00 debited from A/c [ACCT_1] on 01-12-26 to VPA [VPA_1] (SRI BALAJI MEDICAL STORES). UPI Ref [REF_1]. Not you? Call 1800.",
  "Your UPI txn of Rs.2,499.00 Ref [REF_1] has failed. Amount debited will be reversed.",
  "Rs.2,499.00 credited to A/c [ACCT_1] on 03-12-26 towards refund from AMAZON Ref [REF_2].",
  "Rs.2499.00 credited to A/c [ACCT_1] on 10-12-26. Reversal of UPI txn Ref [REF_1].",
  "Your OTP for login is 482193. Do not share it.",
  "Rs 5,000 withdrawn at ATM on 05-12-26 from A/c [ACCT_1]. Txn declined, cash not dispensed. Avl bal Rs 12,040.",
].map((text, i) => ({ id: `m${i + 1}`, text }));

const model = geminiClient({ apiKey: key, models: process.argv[2] ? [process.argv[2]] : undefined });
const t = Date.now();
await runAgent({ messages, asOf: "2026-12-20" }, model, (e) => {
  if (e.t === "step") console.log(`#${e.n} ${e.tool} ${JSON.stringify(e.args)}\n   -> ${JSON.stringify(e.result)}`);
  else if (e.t === "done") console.log("DONE", e.model, e.turns, "turns", JSON.stringify(e.cases.map((c) => [c.caseId, c.kind, c.verdict, c.rupees, c.debitIds, c.reversalIds])), e.summary);
  else console.log(e.t, JSON.stringify(e).slice(0, 300));
});
console.log(`${Date.now() - t} ms`);
