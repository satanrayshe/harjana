export interface KeyClaim {
  debitAny: string[];
  reversalAny: string[];
  rupees: number;
}
export interface KeyEntry {
  owed: KeyClaim[];
  mustAsk: boolean;
  answer: string | null;
  totalRupees: number;
}
export interface Claim {
  debitIds: string[];
  reversalIds: string[];
  rupees: number;
}
export interface RunRecord {
  asked: boolean;
  error: string | null;
  /** Only claims with money owed. */
  claims: Claim[];
}
export interface Grade {
  pass: boolean;
  overclaim: boolean;
  claimed: number;
  why: string;
}

const within = (ids: string[], allowed: string[]) => ids.every((id) => allowed.includes(id));

function matches(c: Claim, k: KeyClaim): boolean {
  if (c.rupees !== k.rupees) return false;
  if (c.debitIds.length === 0 || !within(c.debitIds, k.debitAny)) return false;
  if (k.reversalAny.length === 0) return c.reversalIds.length === 0;
  return c.reversalIds.length > 0 && within(c.reversalIds, k.reversalAny);
}

/** Strict: every claim must match one key entry and every key entry must be claimed. */
export function grade(run: RunRecord, key: KeyEntry): Grade {
  const claimed = run.claims.reduce((s, c) => s + c.rupees, 0);
  const overclaim = claimed > key.totalRupees;
  const out = (pass: boolean, why: string): Grade => ({ pass, overclaim, claimed, why });
  if (run.error) return out(false, `error: ${run.error}`);
  if (run.asked !== key.mustAsk) return out(false, key.mustAsk ? "did not ask for the missing fact" : "asked a question that was not needed");
  if (run.claims.length !== key.owed.length) return out(false, `${run.claims.length} claims, key has ${key.owed.length}`);
  const left = [...key.owed];
  for (const c of run.claims) {
    const i = left.findIndex((k) => matches(c, k));
    if (i < 0) return out(false, `claim ${c.debitIds.join("+")}>${c.reversalIds.join("+") || "none"} Rs ${c.rupees} is not in the key`);
    left.splice(i, 1);
  }
  return out(true, "ok");
}
