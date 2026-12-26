"use client";
import { describeStep } from "@/lib/client/describe";
import type { RunView } from "@/lib/client/run";

/** The agent's work, one row per real tool call, as it streams in. */
export function Ledger({ view, show, messageCount }: { view: RunView; show: (s: string) => string; messageCount: number }) {
  const running = view.phase === "running";
  const refused = view.steps.filter((s) => !s.ok).length;
  return (
    <section aria-labelledby="ledger-h">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="ledger-h" className="label">
          Agent log
        </h2>
        <p className="font-mono text-[11px] text-muted" aria-live="polite">
          {view.model ?? "starting"}
          {view.steps.length > 0 && ` · ${view.steps.length} tool ${view.steps.length === 1 ? "call" : "calls"}`}
          {refused > 0 && ` · ${refused} refused by checks`}
        </p>
      </div>
      <ol className="mt-2 border-t border-rule">
        {view.steps.map((s) => {
          const line = describeStep(s);
          return (
            <li key={s.n} className="row-in border-b border-rule">
              <details className="group">
                <summary className="flex cursor-pointer list-none gap-3 py-2.5 pr-1 [&::-webkit-details-marker]:hidden">
                  <span className="w-5 shrink-0 pt-0.5 font-mono text-[11px] text-muted">{String(s.n).padStart(2, "0")}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-medium ${s.ok ? "" : "text-accent-ink"}`}>{line.action}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-muted [overflow-wrap:anywhere]">{show(line.detail)}</span>
                  </span>
                  <span className="shrink-0 pt-0.5 font-mono text-[11px] text-muted group-open:hidden" aria-hidden>
                    {s.tool}
                  </span>
                </summary>
                <pre className="mb-3 ml-8 overflow-x-auto border-l-2 border-rule bg-paper-2/60 p-2.5 font-mono text-[11px] leading-relaxed">
                  {`${s.tool}(${JSON.stringify(s.args, null, 1)})\n→ ${JSON.stringify(s.result, null, 1)}`}
                </pre>
              </details>
            </li>
          );
        })}
        {running && (
          <li className="flex gap-3 border-b border-rule py-2.5" role="status">
            <span className="working w-5 shrink-0 pt-0.5 font-mono text-[11px] text-accent">▮</span>
            <span className="text-sm text-muted">{view.steps.length === 0 ? `Reading ${messageCount} messages` : "Working on the next step"}</span>
          </li>
        )}
      </ol>
      {view.steps.length > 0 && <p className="mt-2 text-xs text-muted">Open any row to see the exact call and what the code returned.</p>}
    </section>
  );
}
