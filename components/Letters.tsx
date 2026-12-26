"use client";
import { useEffect, useRef, useState } from "react";
import type { Msg } from "@/lib/agent/types";
import { bankComplaint, escalationDates, followUpIcs, ombudsmanDraft, prettyDate, UNKNOWN_BANK, type BankGroup } from "@/lib/letters";

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const field = "mt-1 w-full border border-rule bg-sheet px-2.5 py-2 text-sm";
const quiet = "border border-ink px-3 py-2 text-sm font-medium transition-colors duration-150 hover:bg-ink hover:text-paper";

/** Letters are built in the browser from the validated cases; the real account details are put back here. */
export function Letters({ group, messages, asOf, show }: { group: BankGroup; messages: Msg[]; asOf: string; show: (s: string) => string }) {
  const [tab, setTab] = useState<"bank" | "ombudsman">("bank");
  const [name, setName] = useState("");
  const [bank, setBank] = useState(group.bank === UNKNOWN_BANK ? "" : group.bank);
  const [copied, setCopied] = useState(false);
  const named: BankGroup = { ...group, bank: bank.trim() || UNKNOWN_BANK };
  const profile = { name, complaintDate: asOf };
  const text = show(tab === "bank" ? bankComplaint(named, messages, asOf, profile) : ombudsmanDraft(named, asOf, profile));
  const { opens, closes } = escalationDates(asOf);
  const slug = named.bank.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase();
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (copyTimer.current && clearTimeout(copyTimer.current)), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return; // clipboard blocked: the text is still selectable in the box
    }
    setCopied(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 1600);
  };
  const tabClass = (on: boolean) => `-mb-px border-b-2 px-1 pb-2 text-sm ${on ? "border-accent font-medium" : "border-transparent text-muted hover:text-ink"}`;
  return (
    <section className="mt-8" aria-label={`Letters for ${named.bank}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted">
          Your name, for the signature
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Stays in this browser" />
        </label>
        <label className="text-xs text-muted">
          Bank
          <input className={field} value={bank} onChange={(e) => setBank(e.target.value)} placeholder="e.g. HDFC Bank" />
        </label>
      </div>

      <div role="tablist" aria-label="Documents" className="mt-5 flex gap-5 border-b border-rule">
        <button role="tab" aria-selected={tab === "bank"} className={tabClass(tab === "bank")} onClick={() => setTab("bank")}>
          Complaint to the bank
        </button>
        <button role="tab" aria-selected={tab === "ombudsman"} className={tabClass(tab === "ombudsman")} onClick={() => setTab("ombudsman")}>
          Ombudsman draft (day 30)
        </button>
      </div>
      <pre role="tabpanel" tabIndex={0} className="mt-3 max-h-[26rem] overflow-auto border border-rule bg-sheet p-4 font-serif text-[13.5px] leading-relaxed whitespace-pre-wrap">
        {text}
      </pre>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={quiet} onClick={copy}>
          <span aria-live="polite">{copied ? "Copied" : "Copy text"}</span>
        </button>
        <button className={quiet} onClick={() => download(`harjana-${tab}-${slug}.txt`, text, "text/plain")}>
          Download .txt
        </button>
      </div>

      <div className="mt-6 border-t border-ink pt-4">
        <h3 className="label">The follow-up clock</h3>
        <ol className="mt-3 grid gap-3 text-[13px] sm:grid-cols-3 sm:gap-2">
          <li>
            <p className="font-mono">{prettyDate(asOf)}</p>
            <p className="mt-0.5 text-muted">Send the complaint</p>
          </li>
          <li className="sm:border-l sm:border-rule sm:pl-2">
            <p className="font-mono">{prettyDate(opens)}</p>
            <p className="mt-0.5 text-muted">No reply in 30 days: the Ombudsman opens to you</p>
          </li>
          <li className="sm:border-l sm:border-rule sm:pl-2">
            <p className="font-mono">{prettyDate(closes)}</p>
            <p className="mt-0.5 text-muted">Last day to file, 90 days later</p>
          </li>
        </ol>
        <button className={`${quiet} mt-4`} onClick={() => download(`harjana-follow-up-${slug}.ics`, followUpIcs(asOf, named.bank, named.total), "text/calendar")}>
          Add both dates to my calendar (.ics)
        </button>
      </div>
    </section>
  );
}
