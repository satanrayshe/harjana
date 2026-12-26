"use client";
import { useEffect, useState } from "react";
import type { CaseRecord, Msg } from "@/lib/agent/types";
import type { RunResult } from "@/lib/client/run";
import { caseSentence } from "@/lib/client/describe";
import { inr, prettyDate } from "@/lib/format";
import { owedByBank } from "@/lib/letters";
import { daysBetween, type ClaimResult } from "@/lib/rules/compute";
import { citationFor, RULES } from "@/lib/rules/table";


function useCountUp(target: number): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (target === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = requestAnimationFrame(() => setValue(target));
      return () => cancelAnimationFrame(id);
    }
    const start = performance.now();
    let id = requestAnimationFrame(function tick(now) {
      const p = Math.min(1, (now - start) / 700);
      setValue(Math.round(target * (1 - (1 - p) ** 3)));
      if (p < 1) id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [target]);
  return value;
}

const STATUS: Record<CaseRecord["verdict"], { text: string; strong: boolean }> = {
  owed: { text: "Owed", strong: true },
  not_owed: { text: "Returned on time", strong: false },
  not_yet: { text: "Not overdue yet", strong: false },
  refused: { text: "Not covered", strong: false },
  needs_evidence: { text: "Needs a fact", strong: false },
};
const KIND_NOTE: Partial<Record<CaseRecord["kind"], string>> = {
  merchant_dispute: "The payment went through; a refund is between you and the seller.",
  fraud: "Unauthorised transactions fall under a different RBI rule on customer liability.",
  out_of_scope: "Outside this rule: an international payment, or a failure not caused by the bank.",
};

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="label">{k}</dt>
      <dd className="mt-0.5 font-mono text-[13px]">{v}</dd>
    </div>
  );
}

/** The same dates as the facts above, drawn to scale: the allowed days, then the late ones. */
function Timeline({ r }: { r: ClaimResult }) {
  const end = r.reversalDate ?? r.asOf;
  const last = end > r.deadline ? end : r.deadline;
  const span = Math.max(1, daysBetween(r.txnDate, last));
  const due = (daysBetween(r.txnDate, r.deadline) / span) * 100;
  const late = end > r.deadline;
  return (
    <div className="mt-4" aria-hidden>
      <div className="relative h-1.5 bg-rule">
        <span className="absolute inset-y-0 left-0 bg-ink/45" style={{ width: `${due}%` }} />
        {late && <span className="absolute inset-y-0 right-0 bg-accent" style={{ left: `${due}%` }} />}
        <span className="absolute -inset-y-1 w-px bg-ink" style={{ left: `${due}%` }} />
      </div>
      <div className="relative mt-1.5 h-4 font-mono text-[10px] tracking-wider text-muted uppercase">
        <span className="absolute left-0">Debited</span>
        {late && due > 22 && due < 70 && (
          <span className="absolute -translate-x-1/2" style={{ left: `${due}%` }}>
            Due back
          </span>
        )}
        <span className={`absolute right-0 ${late ? "text-accent-ink" : ""}`}>{late ? (r.reversalDate ? `Returned ${r.daysLate} late` : `${r.daysLate} late, still out`) : "Due back"}</span>
      </div>
    </div>
  );
}

function CaseCard({ c, texts, show }: { c: CaseRecord; texts: Map<string, string>; show: (s: string) => string }) {
  const st = STATUS[c.verdict];
  const r = c.result;
  return (
    <li className="border-t border-rule py-4 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 className="text-[15px] font-medium">
          {inr(c.amount)} {r ? `· ${RULES[r.ruleId].system}` : c.counterparty ? `· ${show(c.counterparty)}` : ""}
        </h4>
        <p className={`font-mono text-xs uppercase tracking-wider ${st.strong ? "font-medium text-accent-ink" : "text-muted"}`}>
          {st.text}
          {c.verdict === "owed" && ` ${inr(c.rupees)}${r?.running ? " so far" : ""}`}
        </p>
      </div>
      {r && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <Fact k="Debited (T)" v={prettyDate(r.txnDate)} />
          <Fact k={`Due back (T+${r.tatDays})`} v={prettyDate(r.deadline)} />
          <Fact k="Returned" v={r.reversalDate ? prettyDate(r.reversalDate) : "Not yet"} />
          <Fact k="Days late" v={r.daysLate === 0 ? "0" : `${r.daysLate} × ₹100`} />
        </dl>
      )}
      {r && <Timeline r={r} />}
      <p className="mt-3 text-sm leading-relaxed">{caseSentence(c) ?? show(c.reason)}</p>
      {c.missing && <p className="mt-1.5 text-sm leading-relaxed">To settle it, find: {show(c.missing)}</p>}
      {!r && KIND_NOTE[c.kind] && <p className="mt-1.5 text-sm leading-relaxed text-muted">{KIND_NOTE[c.kind]}</p>}
      <details className="mt-2.5 text-[13px]">
        <summary className="cursor-pointer text-muted underline decoration-rule underline-offset-4">
          Evidence: {[...c.debitIds, ...c.reversalIds].join(", ")}
          {r && " and the rule"}
        </summary>
        <div className="mt-2 space-y-2 border-l-2 border-rule pl-3">
          {r && (
            <p className="text-[13px] leading-relaxed">
              <span className="label">The agent&rsquo;s note</span> {show(c.reason)}
            </p>
          )}
          {[...c.debitIds, ...c.reversalIds].map((id) => (
            <p key={id} className="font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">
              <span className="text-muted">{id}</span> {show(texts.get(id) ?? "")}
            </p>
          ))}
          {r && c.txnDate && (
            <p className="font-serif text-[13px] leading-relaxed italic">
              “{RULES[r.ruleId].quote}” <span className="font-sans text-xs text-muted not-italic">{citationFor(c.txnDate).short}</span>
            </p>
          )}
        </div>
      </details>
    </li>
  );
}

export function ClaimFile({ result, messages, asOf, show }: { result: RunResult; messages: Msg[]; asOf: string; show: (s: string) => string }) {
  const groups = owedByBank(result.cases, messages);
  const total = groups.reduce((s, g) => s + g.total, 0);
  const shown = useCountUp(total);
  const texts = new Map(messages.map((m) => [m.id, m.text]));
  const order: CaseRecord["verdict"][] = ["owed", "needs_evidence", "not_yet", "not_owed", "refused"];
  const cases = [...result.cases].sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict));
  const running = groups.some((g) => g.running);
  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="label">{total > 0 ? "Your bank owes you" : "Result"}</p>
          {total > 0 ? (
            <p className="mt-1 font-serif text-5xl font-semibold tabular-nums sm:text-6xl" aria-label={`${total} rupees`}>
              {inr(shown)}
            </p>
          ) : (
            <p className="mt-1 font-serif text-2xl leading-tight font-semibold">Nothing is owed on these messages</p>
          )}
          <p className="mt-2 text-sm text-muted">
            {total > 0
              ? `Counted to ${prettyDate(asOf)}${running ? ", and rising ₹100 a day on what is still unreturned" : ""}. This is compensation, on top of your own money coming back.`
              : "No failed payment here was returned late. The agent does not write a claim it cannot support."}
          </p>
        </div>
        {total > 0 && (
          <p className="stamp mt-1 shrink-0 border-2 border-accent px-2.5 py-1 font-mono text-xs font-medium tracking-widest text-accent uppercase" aria-hidden>
            Claim ready
          </p>
        )}
      </div>

      <h3 className="label mt-7 border-b border-ink pb-2">
        {cases.length} {cases.length === 1 ? "transaction" : "transactions"} examined
      </h3>
      <ul>
        {cases.map((c) => (
          <CaseCard key={c.caseId} c={c} texts={texts} show={show} />
        ))}
      </ul>

      {result.ignored.length > 0 && (
        <section className="border-t border-ink pt-3" aria-labelledby="aside-h">
          <h3 id="aside-h" className="label">
            {result.ignored.length} {result.ignored.length === 1 ? "message" : "messages"} set aside, each with a reason
          </h3>
          <ul className="mt-2 space-y-1.5">
            {result.ignored.map((i) => (
              <li key={i.id} className="flex gap-2 text-[13px] leading-snug">
                <span className="w-7 shrink-0 font-mono text-xs leading-[1.5] text-muted">{i.id}</span>
                <span>{show(i.reason)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
