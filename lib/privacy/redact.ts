// Runs in the browser before anything is sent. Each sensitive value is swapped
// for a stable token ([ACCT_1], [VPA_2], ...) so the agent can still see that
// two messages mention the same account or the same reference number. The map
// from token to real value never leaves the page; letters get the real values
// put back locally with restore().

export type TokenMap = Record<string, string>;
type Kind = "EMAIL" | "VPA" | "ACCT" | "PHONE" | "REF" | "NAME";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z0-9.-]*[A-Za-z]/g;
const VPA = /[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9]+/g;
const CARD_GROUPS = /\b\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4}\b/g;
const REF =
  /(\b(?:ref(?:erence)?|rrn|utr|txn|transaction|id)\b\.?\s*(?:no|id|number|num)?\.?\s*[:#-]?\s*)((?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,})/gi;
const PHONE = /(?<!\d)(?:\+91[\s-]?|91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;
// XX1234, **9087, and masks that keep leading digits such as 4xxx5006.
// A lone x is a mask only after an account word ("A/c X4411"); on its own it is "2 x 1500".
const ACCT_MASK = /(?<![A-Za-z0-9[_])(?:\d{1,8}[xX*]{2,}|[xX*]{2,}|(?<=\b(?:a\/c|ac|acct|account|card)\s{0,2})[xX*])[\s-]?\d{3,}\b/gi;
const ACCT_KEYWORD = /(\b(?:a\/c|acct?|account|card)\s*(?:no\.?|number|ending(?:\s+with)?)?\s*[:-]?\s*)([xX*]?\d{3,})/gi;
// Any run of nine or more digits, wherever it sits. The server refuses exactly this (LONG_DIGITS), so the two cannot disagree.
const LONG_DIGITS = /\d{9,}/g;
// A name word carries no full stop, so "to Rohan Verma. Ref 123" stops at Verma. Initials ("R. Kumar") are allowed.
// Words of one name sit on one line: spaces and tabs only, so a name never runs into the next message.
const WORD = String.raw`(?:[A-Z]\.[ \t]*)*[A-Z][A-Za-z']*`;
const NAME_PHRASE = String.raw`(?:(?:Mr|Mrs|Ms|Shri|Smt|Dr)\.?[ \t]+)?${WORD}(?:[ \t]+${WORD}){0,3}`;
const DEAR = new RegExp(String.raw`(\bDear\s+)(${NAME_PHRASE})`, "g");
const PARTY = new RegExp(
  String.raw`(\b(?:to|To|TO|from|From|FROM|by|By|BY|payee|Payee|PAYEE|beneficiary|Beneficiary|BENEFICIARY|towards|Towards|TOWARDS)\s+)(${NAME_PHRASE})`,
  "g",
);
// Hinglish puts the payee before "ko", and many alerts put it just before the UPI handle.
const NAME_BEFORE = new RegExp(String.raw`()(${WORD}(?:[ \t]+${WORD}){0,3})(?=[ \t]+(?:ko\b|\(?\[VPA_\d+\]))`, "g");

// Words that mean the phrase after "to/from" is not a person's name.
const NOT_A_NAME = new Set(
  `your you a ac account acct bank vpa upi card rs inr ref on the neft imps rtgs atm avl bal balance customer sir madam
  cardholder user member merchant beneficiary not call sms if info self wallet credit debit loan emi refund reversal
  payment transfer mobile linked an at for of ai assistant agent model system bot notice any all`.split(/\s+/),
);

// Business words and well-known brands. These are kept in clear because the
// agent needs them to tell a merchant payment (T+5) from a transfer to a
// person (T+1), and a company name is not personal data.
const BUSINESS = new Set(
  `store stores mart medical medicals pharmacy chemist chemists traders trading enterprises enterprise pvt ltd limited
  services service foods food cafe restaurant hotel kirana electricals electronics fuel fuels petroleum petrol travels
  tech technologies solutions india online pay payments recharge bazaar supermarket sweets bakery dairy agency agencies
  textiles garments jewellers hospital clinic school college university insurance finance motors mobiles telecom
  broadband power electricity gas water corporation municipal railways railway airlines metro company co llp inc sons
  brothers bros shop shoppe general provision provisions fashion fashions retail wholesale industries labs studio
  swiggy zomato amazon flipkart irctc uber ola paytm phonepe gpay myntra bigbasket blinkit zepto netflix jio airtel
  vi bsnl dmart makemytrip bookmyshow lic nykaa meesho ajio razorpay billdesk cred dunzo rapido spotify google apple
  hotstar tata reliance bescom hdfc icici sbi axis kotak pnb bob canara idfc indusind federal idbi rbl`.split(/\s+/),
);

const bare = (w: string) => w.toLowerCase().replace(/[.']/g, "");

/**
 * The phrase after "to/from" often runs on into bank words ("Meena Iyer A/c",
 * "Rohan Verma Ref"). Cut it at the first such word, then decide: a business
 * stays in clear, anything else is a person's name.
 */
function splitParty(phrase: string): { name: string; rest: string } | null {
  const parts = phrase.split(/([ \t]+)/); // words at even positions, gaps at odd
  let end = parts.length;
  for (let i = 0; i < parts.length; i += 2) {
    if (NOT_A_NAME.has(bare(parts[i]))) {
      end = i;
      break;
    }
  }
  const kept = parts.slice(0, end).join("").replace(/[ \t]+$/, "");
  if (!kept) return null;
  if (kept.split(/[ \t]+/).some((w) => BUSINESS.has(bare(w)))) return null;
  return { name: kept, rest: phrase.slice(kept.length) };
}

/** Pass the map from an earlier call to keep its tokens and continue the numbering. */
export function redact(input: string, known: TokenMap = {}): { text: string; map: TokenMap; counts: Record<Kind, number> } {
  const map: TokenMap = { ...known };
  const byValue = new Map<string, string>();
  const counts: Record<Kind, number> = { EMAIL: 0, VPA: 0, ACCT: 0, PHONE: 0, REF: 0, NAME: 0 };
  for (const [t, value] of Object.entries(known)) {
    const m = /^\[([A-Z]+)_(\d+)\]$/.exec(t);
    if (!m || !(m[1] in counts)) continue;
    const kind = m[1] as Kind;
    byValue.set(`${kind}:${value}`, t);
    counts[kind] = Math.max(counts[kind], Number(m[2]));
  }

  const token = (kind: Kind, value: string): string => {
    const key = `${kind}:${value}`;
    const seen = byValue.get(key);
    if (seen) return seen;
    counts[kind] += 1;
    const t = `[${kind}_${counts[kind]}]`;
    byValue.set(key, t);
    map[t] = value;
    return t;
  };

  let text = input;
  text = text.replace(EMAIL, (m) => token("EMAIL", m));
  text = text.replace(VPA, (m) => token("VPA", m));
  text = text.replace(CARD_GROUPS, (m) => token("ACCT", m));
  text = text.replace(REF, (_m, pre: string, value: string) => pre + token("REF", value));
  text = text.replace(PHONE, (m) => token("PHONE", m));
  text = text.replace(ACCT_MASK, (m) => token("ACCT", m));
  text = text.replace(ACCT_KEYWORD, (_m, pre: string, value: string) => pre + token("ACCT", value));
  text = text.replace(LONG_DIGITS, (m) => token("REF", m));

  const nameOrKeep = (pre: string, phrase: string): string => {
    const trailing = /[\s.,']+$/.exec(phrase)?.[0] ?? "";
    const core = trailing ? phrase.slice(0, -trailing.length) : phrase;
    const party = splitParty(core);
    if (!party) return pre + phrase;
    return pre + token("NAME", party.name) + party.rest + trailing;
  };
  text = text.replace(DEAR, (_m, pre: string, phrase: string) => nameOrKeep(pre, phrase));
  text = text.replace(PARTY, (_m, pre: string, phrase: string) => nameOrKeep(pre, phrase));
  text = text.replace(NAME_BEFORE, (_m, pre: string, phrase: string) => nameOrKeep(pre, phrase));

  return { text, map, counts };
}

const TOKEN = /\[(?:EMAIL|VPA|ACCT|PHONE|REF|NAME)_\d+\]/g;
const BARE_TOKEN = /\b(?:EMAIL|VPA|ACCT|PHONE|REF|NAME)_\d+\b/g;

export function restore(text: string, map: TokenMap): string {
  // The model sometimes drops the brackets when it quotes a placeholder.
  return text.replace(TOKEN, (t) => map[t] ?? t).replace(BARE_TOKEN, (t) => map[`[${t}]`] ?? t);
}

/** The text with every placeholder blanked, for code that reads numbers or words out of a message. */
export function stripTokens(text: string): string {
  return text.replace(TOKEN, " ");
}

export interface Leak {
  kind: "email" | "vpa" | "phone" | "account_mask" | "long_number";
  count: number;
}

/**
 * Used by the server to refuse text that was not redacted. It reports kinds
 * and counts only, never the values. Names cannot be detected this way.
 */
export function findLeaks(text: string): Leak[] {
  const checks: [Leak["kind"], RegExp][] = [
    ["email", EMAIL],
    ["vpa", VPA],
    ["phone", PHONE],
    ["account_mask", ACCT_MASK],
    ["long_number", LONG_DIGITS],
  ];
  const leaks: Leak[] = [];
  let rest = text;
  for (const [kind, re] of checks) {
    const count = rest.match(re)?.length ?? 0;
    if (count > 0) leaks.push({ kind, count });
    rest = rest.replace(re, " ");
  }
  return leaks;
}
