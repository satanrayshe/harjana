"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ClaimFile } from "@/components/ClaimFile";
import { Ledger } from "@/components/Ledger";
import { Letters } from "@/components/Letters";
import { RuleTable } from "@/components/RuleTable";
import type { AgentEvent, Msg } from "@/lib/agent/types";
import { EMPTY, reduce, useAgentRun, type RunView } from "@/lib/client/run";
import { parseCsv, splitMessages } from "@/lib/inbox";
import { owedByBank, prettyDate } from "@/lib/letters";
import { redact, restore, type TokenMap } from "@/lib/privacy/redact";
import { buildSamples } from "@/lib/sample";
import { LIMITS } from "@/lib/limits";

const todayInIndia = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const noop = () => () => {};

interface Recorded {
  recordedOn: string;
  asOf: string;
  model: string;
  text: string;
  events: AgentEvent[];
}
interface RunContext {
  messages: Msg[];
  map: TokenMap;
  asOf: string;
}

const KIND_WORDS: Record<string, [string, string]> = {
  ACCT: ["account or card number", "account or card numbers"],
  VPA: ["UPI ID", "UPI IDs"],
  REF: ["reference number", "reference numbers"],
  PHONE: ["phone number", "phone numbers"],
  NAME: ["name", "names"],
  EMAIL: ["email address", "email addresses"],
};

function Redacted({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\[[A-Z]+_\d+\])/g).map((part, i) =>
        /^\[[A-Z]+_\d+\]$/.test(part) ? (
          <mark key={i} className="bg-ink px-1 text-[0.92em] text-paper">
            {part.slice(1, -1)}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

const primary =
  "bg-accent px-4 py-3 text-[15px] font-medium text-white transition-[background-color,transform] duration-150 hover:bg-accent-ink active:translate-y-px disabled:cursor-not-allowed disabled:bg-rule disabled:text-muted";
const quiet = "border border-ink px-3 py-2.5 text-sm font-medium transition-colors duration-150 hover:bg-ink hover:text-paper disabled:cursor-not-allowed disabled:border-rule disabled:text-muted disabled:hover:bg-transparent";

export default function Home() {
  const today = useSyncExternalStore(noop, todayInIndia, () => null);
  const [text, setText] = useState("");
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null);
  const [ctx, setCtx] = useState<RunContext | null>(null);
  const [answer, setAnswer] = useState("");
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const [localError, setLocalErrorState] = useState<{ code: string; message: string } | null>(null);
  const setLocalError = (message: string | null, code = "bad_input") => setLocalErrorState(message ? { code, message } : null);
  const { view, start, answer: sendAnswer, reset, show: showView } = useAgentRun();
  const resultRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const replay = useRef<ReturnType<typeof setInterval> | null>(null);

  const prepared = useMemo(() => {
    const r = redact(csv ? csv.text : text);
    return { messages: csv ? parseCsv(r.text) : splitMessages(r.text), map: r.map, counts: r.counts };
  }, [text, csv]);
  const hidden = Object.values(prepared.counts).reduce((a, b) => a + b, 0);
  const busy = view.phase === "running";
  const samples = useMemo(() => (today ? buildSamples(today) : []), [today]);
  const show = (s: string) => (ctx ? restore(s, ctx.map) : s);

  useEffect(() => {
    if (view.phase === "done") resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [view.phase]);
  useEffect(() => () => void (replay.current && clearInterval(replay.current)), []);

  const stopReplay = () => {
    if (replay.current) clearInterval(replay.current);
    replay.current = null;
    setRecorded(null);
  };

  function run(source?: string) {
    if (!today) return;
    stopReplay();
    setLocalError(null);
    const r = source === undefined ? prepared : (() => { const x = redact(source); return { messages: splitMessages(x.text), map: x.map, counts: x.counts }; })();
    if (r.messages.length === 0) return setLocalError("Paste at least one bank message first, or try the sample inbox.");
    if (r.messages.length > LIMITS.messages) return setLocalError(`That is ${r.messages.length} messages. One run takes up to ${LIMITS.messages}; paste the ones from around the failed payment.`);
    if (r.messages.some((m) => m.text.length > LIMITS.charsPerMessage)) return setLocalError("One message is very long. Put a blank line between messages so they can be told apart.");
    setCtx({ messages: r.messages, map: r.map, asOf: today });
    setAnswer("");
    start(r.messages, today);
    requestAnimationFrame(() => logRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }

  function runSample(id: string) {
    const s = samples.find((x) => x.id === id);
    if (!s) return;
    setCsv(null);
    setText(s.text);
    run(s.text);
  }

  function submitAnswer(e: React.FormEvent) {
    e.preventDefault();
    if (!ctx || !answer.trim()) return;
    const r = redact(answer.trim(), ctx.map);
    setCtx({ ...ctx, map: r.map });
    sendAnswer(r.text);
  }

  async function playRecorded() {
    stopReplay();
    setLocalError(null);
    let rec: Recorded;
    try {
      rec = (await (await fetch("/recorded-run.json")).json()) as Recorded;
    } catch {
      return setLocalError("The recorded run could not be loaded. Check your connection.", "network");
    }
    const r = redact(rec.text);
    setCsv(null);
    setText(rec.text);
    setCtx({ messages: splitMessages(r.text), map: r.map, asOf: rec.asOf });
    setRecorded(rec);
    let v: RunView = { ...EMPTY, phase: "running", recorded: true };
    showView(v);
    let i = 0;
    replay.current = setInterval(() => {
      if (i >= rec.events.length) {
        if (replay.current) clearInterval(replay.current);
        replay.current = null;
        return;
      }
      v = reduce(v, rec.events[i++]);
      showView(v);
    }, 420);
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 200_000) return setLocalError("That file is larger than 200 KB. Export only the weeks around the failed payment.");
    setLocalError(null);
    setCsv({ name: f.name, text: await f.text() });
  }

  function clear() {
    stopReplay();
    reset();
    setCtx(null);
    setText("");
    setCsv(null);
    setLocalError(null);
  }

  const groups = view.result ? owedByBank(view.result.cases) : [];
  const error = localError ?? view.error;
  const started = view.phase !== "idle";

  return (
    <div className="min-h-dvh p-2 sm:p-4 lg:p-6">
      <div className="paper mx-auto max-w-[1180px] rounded-[14px] px-4 pt-5 pb-8 sm:px-8 sm:pt-7 lg:px-10">
        <header className="border-b border-ink pb-5">
          <p className="flex items-baseline gap-3">
            <span className="font-serif text-xl leading-none font-semibold tracking-tight">Harjana</span>
            <span className="label">हर्जाना · compensation</span>
          </p>
          <h1 className="mt-4 max-w-[46rem] font-serif text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-4xl">
            When a failed payment comes back late, your bank owes you ₹100 for every day.
          </h1>
          <p className="mt-3 max-w-[40rem] text-[15px] leading-relaxed">Paste your bank SMS. The agent finds the late ones, counts the days against the RBI rule, refuses what is not owed, and writes the claim.</p>
        </header>

        <div className="mt-6 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <section aria-labelledby="intake-h">
              <div className="flex items-baseline justify-between">
                <h2 id="intake-h" className="label">
                  Your messages
                </h2>
                {(text || csv || started) && (
                  <button className="text-xs text-muted underline underline-offset-4 hover:text-ink" onClick={clear}>
                    Clear everything
                  </button>
                )}
              </div>

              {csv ? (
                <div className="mt-2 flex items-center justify-between gap-3 border border-rule bg-sheet px-3 py-3">
                  <p className="min-w-0 truncate font-mono text-[13px]">
                    {csv.name} · {prepared.messages.length} rows
                  </p>
                  <button className="shrink-0 text-xs underline underline-offset-4" onClick={() => setCsv(null)}>
                    Remove
                  </button>
                </div>
              ) : (
                <textarea
                  aria-labelledby="intake-h"
                  aria-describedby="intake-help"
                  className="mt-2 block h-44 w-full resize-y border border-rule bg-sheet p-3 font-mono text-[13px] leading-relaxed placeholder:text-muted/80 sm:h-52"
                  placeholder={"Paste bank SMS here, one per line or with a blank line between them.\n\nEnglish, Hindi or Hinglish. Debit alerts, failure notices and reversal credits."}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !busy) run();
                  }}
                  spellCheck={false}
                />
              )}
              <p id="intake-help" className="mt-2 text-xs leading-relaxed text-muted">
                Account and card numbers, UPI IDs, phone numbers, reference numbers and people&rsquo;s names are replaced with placeholders in this browser before anything is sent. The server refuses text that still has them and keeps nothing.
              </p>

              {prepared.messages.length > 0 && (
                <details className="mt-3 border border-rule bg-paper-2/50 text-[13px]">
                  <summary className="cursor-pointer px-3 py-2.5">
                    {prepared.messages.length} {prepared.messages.length === 1 ? "message" : "messages"}, {hidden} personal {hidden === 1 ? "detail" : "details"} hidden. See exactly what will be sent
                  </summary>
                  <div className="border-t border-rule px-3 py-2.5">
                    <p className="text-xs text-muted">
                      {Object.entries(prepared.counts)
                        .filter(([, n]) => n > 0)
                        .map(([k, n]) => `${n} ${KIND_WORDS[k][n === 1 ? 0 : 1]}`)
                        .join(", ") || "Nothing needed hiding."}
                    </p>
                    <ol className="mt-2 max-h-64 space-y-2 overflow-auto">
                      {prepared.messages.map((m) => (
                        <li key={m.id} className="font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">
                          <span className="text-muted">{m.id}</span> <Redacted text={m.text} />
                        </li>
                      ))}
                    </ol>
                  </div>
                </details>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {text.trim() || csv ? (
                  <button className={view.phase === "question" ? quiet : primary} disabled={busy || !today} onClick={() => run()}>
                    {busy ? "Agent is working" : started ? "Run again" : "Find what I am owed"}
                  </button>
                ) : (
                  <button className={primary} disabled={busy || !today} onClick={() => runSample("inbox")}>
                    Try it on a sample inbox
                  </button>
                )}
                <button className={quiet} disabled={busy} onClick={() => fileRef.current?.click()}>
                  Upload statement CSV
                </button>
                <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="sr-only" tabIndex={-1} aria-label="Statement CSV file" onChange={onFile} />
              </div>
              <p className="mt-3 text-[13px] text-muted">
                Other samples:{" "}
                <button className="underline underline-offset-4 hover:text-ink disabled:no-underline" disabled={busy || !today} onClick={() => runSample("inbox")}>
                  11 mixed messages
                </button>
                {" · "}
                <button className="underline underline-offset-4 hover:text-ink disabled:no-underline" disabled={busy || !today} onClick={() => runSample("question")}>
                  one where the agent has to ask you something
                </button>
                {" · "}
                <button className="underline underline-offset-4 hover:text-ink disabled:no-underline" disabled={busy} onClick={playRecorded}>
                  replay a recorded run
                </button>
              </p>

              {error && (
                <div role="alert" className="mt-4 border border-ink bg-sheet px-3 py-3 text-sm leading-relaxed">
                  <p className="font-medium">
                    {error.code === "quota" ? "The free model quota has run out for now" : error.code === "leak" ? "Stopped before sending" : error.code === "bad_input" ? "Check the input" : "The run did not finish"}
                  </p>
                  <p className="mt-0.5">{error.message}</p>
                  {error.code !== "bad_input" && error.code !== "leak" && error.code !== "network" && (
                    <button className={`${quiet} mt-3`} onClick={playRecorded}>
                      Show a recorded run instead
                    </button>
                  )}
                </div>
              )}
            </section>

            {started && (
              <div ref={logRef} className="mt-8 scroll-mt-4">
                {recorded && (
                  <p className="mb-3 border border-ink bg-ink px-3 py-2 font-mono text-xs leading-relaxed text-paper">
                    RECORDED RUN, not a live call. Captured on {prettyDate(recorded.recordedOn)} with {recorded.model} on the sample inbox, replayed step by step.
                  </p>
                )}
                <Ledger view={view} show={show} messageCount={ctx?.messages.length ?? 0} />
              </div>
            )}

            {view.phase === "question" && view.question && (
              <form onSubmit={submitAnswer} className="row-in mt-5 border-2 border-ink bg-sheet p-4">
                <p className="label text-accent-ink">The agent stopped to ask you</p>
                <p className="mt-2 font-serif text-lg leading-snug">{show(view.question.question)}</p>
                <p className="mt-1.5 text-xs text-muted">The messages cannot settle this, and the answer changes the amount.</p>
                <label className="sr-only" htmlFor="answer">
                  Your answer
                </label>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input id="answer" autoFocus className="min-w-0 flex-1 border border-rule bg-paper px-3 py-2.5 text-sm" value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={LIMITS.answerChars} placeholder="Answer in a few words" />
                  <button className={primary} disabled={!answer.trim()}>
                    Answer and continue
                  </button>
                </div>
              </form>
            )}
          </div>

          <div ref={resultRef} className="scroll-mt-4">
            <div className="bracketed border border-rule bg-sheet p-4 shadow-[0px_0px_0px_1px_rgba(0,0,0,0.06),0px_1px_1px_-0.5px_rgba(0,0,0,0.06),0px_3px_3px_-1.5px_rgba(0,0,0,0.06),_0px_6px_6px_-3px_rgba(0,0,0,0.06),0px_12px_12px_-6px_rgba(0,0,0,0.06),0px_24px_24px_-12px_rgba(0,0,0,0.06)] sm:p-7">
              {view.result && ctx ? (
                <>
                  <ClaimFile result={view.result} messages={ctx.messages} asOf={ctx.asOf} show={show} />
                  {groups.map((g) => (
                    <Letters key={g.bank} group={g} messages={ctx.messages} asOf={ctx.asOf} show={show} />
                  ))}
                </>
              ) : (
                <RuleTable />
              )}
            </div>
          </div>
        </div>

        <footer className="mt-10 flex flex-wrap justify-between gap-x-8 gap-y-2 border-t border-rule pt-4 text-xs leading-relaxed text-muted">
          <p className="max-w-[46rem]">
            Harjana prepares a claim; it cannot contact a bank or file anything for you. It is not legal advice. The agent runs on Google Gemini (gemini-3.1-flash-lite, or gemini-3.5-flash-lite when that is busy); every date and rupee figure is computed and checked by code, not by the model.
          </p>
          <p>
            <a className="underline underline-offset-4" href="https://github.com/satanrayshe/harjana">
              Source and evals
            </a>
            {" · "}
            <Link className="underline underline-offset-4" href="/privacy">
              Privacy and terms
            </Link>
          </p>
        </footer>
      </div>
    </div>
  );
}
