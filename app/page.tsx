"use client";
import { useMemo, useState } from "react";
import { useAgentRun } from "@/lib/client/run";
import { splitMessages } from "@/lib/inbox";
import { redact } from "@/lib/privacy/redact";
import { buildSamples } from "@/lib/sample";

const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export default function Home() {
  const [text, setText] = useState("");
  const { view, start } = useAgentRun();
  const samples = useMemo(() => buildSamples(today()), []);
  const run = (raw: string) => {
    const { text: safe } = redact(raw);
    start(splitMessages(safe), today());
  };
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="text-xl font-semibold">Harjana</h1>
      <textarea className="mt-3 h-40 w-full border p-2" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-2 flex gap-2">
        <button className="border px-3 py-1" onClick={() => run(text)}>Run</button>
        <button className="border px-3 py-1" onClick={() => { setText(samples[0].text); run(samples[0].text); }}>Sample</button>
      </div>
      <pre className="mt-4 whitespace-pre-wrap text-xs">{JSON.stringify(view, null, 1)}</pre>
    </main>
  );
}
