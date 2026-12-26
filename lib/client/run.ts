"use client";
import { useCallback, useRef, useState } from "react";
import type { AgentEvent, CaseRecord, Ignored, Msg } from "@/lib/agent/types";

export type Step = Extract<AgentEvent, { t: "step" }>;
export interface RunResult {
  cases: CaseRecord[];
  ignored: Ignored[];
  summary: string;
  model: string;
  turns: number;
}
export type Phase = "idle" | "running" | "question" | "done" | "error";
export interface RunError {
  code: string;
  message: string;
}
export interface RunView {
  phase: Phase;
  steps: Step[];
  notes: string[];
  model: string | null;
  question: { question: string; aboutIds: string[] } | null;
  result: RunResult | null;
  error: RunError | null;
  /** Set when the view is a stored trace, not a live call. */
  recorded: boolean;
}

export const EMPTY: RunView = { phase: "idle", steps: [], notes: [], model: null, question: null, result: null, error: null, recorded: false };

export function reduce(v: RunView, e: AgentEvent): RunView {
  switch (e.t) {
    case "start":
      return { ...v, model: e.model };
    case "step":
      return { ...v, steps: [...v.steps, e] };
    case "note":
      return { ...v, notes: [...v.notes, e.text] };
    case "question":
      return { ...v, phase: "question", question: { question: e.question, aboutIds: e.aboutIds } };
    case "done":
      return { ...v, phase: "done", result: { cases: e.cases, ignored: e.ignored, summary: e.summary, model: e.model, turns: e.turns } };
    case "error":
      return { ...v, phase: "error", error: { code: e.code, message: e.message } };
  }
}

async function* ndjson(res: Response): AsyncGenerator<AgentEvent> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line) as AgentEvent;
    }
  }
  if (buf.trim()) yield JSON.parse(buf) as AgentEvent;
}

export function useAgentRun() {
  const [view, setView] = useState<RunView>(EMPTY);
  const state = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const stream = useCallback(async (body: unknown, keep: boolean) => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setView((v) => (keep ? { ...v, phase: "running", question: null, error: null } : { ...EMPTY, phase: "running" }));
    try {
      const res = await fetch("/api/agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ac.signal });
      if (!res.ok || !res.body) {
        const err = (await res.json().catch(() => null)) as RunError | null;
        setView((v) => ({ ...v, phase: "error", error: err?.message ? err : { code: "internal", message: `The server answered ${res.status}.` } }));
        return;
      }
      let ended = false;
      for await (const e of ndjson(res)) {
        if (e.t === "question") state.current = e.state;
        if (e.t === "question" || e.t === "done" || e.t === "error") ended = true;
        setView((v) => reduce(v, e));
      }
      if (!ended) setView((v) => ({ ...v, phase: "error", error: { code: "busy", message: "The connection closed before the agent finished. Run it again." } }));
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setView((v) => ({ ...v, phase: "error", error: { code: "network", message: "Could not reach the server. Check your connection and run it again." } }));
    }
  }, []);

  const start = useCallback((messages: Msg[], asOf: string) => stream({ messages, asOf }, false), [stream]);
  const answer = useCallback((text: string) => stream({ state: state.current, answer: text }, true), [stream]);
  const reset = useCallback(() => {
    abort.current?.abort();
    setView(EMPTY);
  }, []);
  const show = useCallback((v: RunView) => {
    abort.current?.abort();
    setView(v);
  }, []);
  return { view, start, answer, reset, show };
}
