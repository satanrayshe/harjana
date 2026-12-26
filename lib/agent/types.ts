import type { ClaimResult } from "@/lib/rules/compute";
import type { RuleId } from "@/lib/rules/table";

export interface Msg {
  id: string;
  text: string;
}

export type CaseKind = "failed_transaction" | "merchant_dispute" | "fraud" | "out_of_scope" | "needs_evidence";
export type Verdict = "owed" | "not_owed" | "not_yet" | "refused" | "needs_evidence";

export interface CaseRecord {
  caseId: string;
  kind: CaseKind;
  verdict: Verdict;
  rupees: number;
  debitIds: string[];
  reversalIds: string[];
  amount: number;
  bank: string | null;
  counterparty: string | null;
  paymentType: RuleId | null;
  txnDate: string | null;
  reversalDate: string | null;
  reason: string;
  missing: string | null;
  result: ClaimResult | null;
}

export interface Ignored {
  id: string;
  reason: string;
}

export interface Session {
  messages: Msg[];
  asOf: string;
  cases: CaseRecord[];
  ignored: Ignored[];
  summary: string;
  questionAsked: boolean;
  /** Messages the one question was about, and whether the user has answered it yet. */
  askedAbout: string[];
  answered: boolean;
  refChallenged: string[];
  /** Set-aside messages the finish check has already asked about. */
  finishChallenged: string[];
  nextCase: number;
}

export interface ToolOutcome {
  result: Record<string, unknown> & { error?: string };
  /** The run must stop and wait for the user's answer. */
  pause?: boolean;
  /** The run is complete. */
  done?: boolean;
}

export type AgentEvent =
  | { t: "start"; model: string; asOf: string; messages: number }
  | { t: "step"; n: number; tool: string; args: Record<string, unknown>; result: Record<string, unknown>; ok: boolean }
  | { t: "note"; text: string }
  | { t: "question"; question: string; aboutIds: string[]; state: string }
  | { t: "done"; cases: CaseRecord[]; ignored: Ignored[]; summary: string; model: string; turns: number }
  | { t: "error"; code: "quota" | "busy" | "bad_input" | "gave_up" | "internal"; message: string };
