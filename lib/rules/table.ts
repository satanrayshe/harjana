// Table 1 of the Reserve Bank of India (Digital Payments - Customer Protection)
// Directions, 2026 (RBI/DPSS/2026-27/484, 24 December 2026), paragraph 4.
// The same table was the Annex to circular DPSS.CO.PD No.629/02.01.014/2019-20
// (20 September 2019), which the Directions repealed and replaced.
// Quotes are verbatim from rbi.org.in. See docs/RULE.md for links.

export type RuleId =
  | "atm"
  | "card_to_card"
  | "card_pos"
  | "card_online"
  | "imps"
  | "upi_p2p"
  | "upi_merchant"
  | "aeps"
  | "apbs"
  | "nach"
  | "wallet_onus";

export interface Rule {
  id: RuleId;
  row: string;
  system: string;
  incident: string;
  tatDays: 1 | 5;
  perDayRupees: 100;
  quote: string;
}

const r = (id: RuleId, row: string, system: string, incident: string, tatDays: 1 | 5, quote: string): Rule => ({
  id,
  row,
  system,
  incident,
  tatDays,
  perDayRupees: 100,
  quote,
});

export const RULES: Record<RuleId, Rule> = {
  atm: r(
    "atm",
    "1(a)",
    "ATM, including Micro-ATM",
    "Customer's account debited but cash not dispensed.",
    5,
    "Pro-active reversal (R) of failed transaction within a maximum of T + 5 days. ₹100/- per day of delay beyond T + 5 days, to the credit of the account holder.",
  ),
  card_to_card: r(
    "card_to_card",
    "2(a)",
    "Card to card transfer",
    "Card account debited but the beneficiary card account not credited.",
    1,
    "Transaction to be reversed (R) latest within T + 1 day, if credit is not effected to the beneficiary account. ₹100/- per day of delay beyond T + 1 day.",
  ),
  card_pos: r(
    "card_pos",
    "2(b)",
    "Card at a Point of Sale machine, including Cash at PoS",
    "Account debited but confirmation not received at merchant location i.e., charge-slip not generated.",
    5,
    "Auto-reversal within T + 5 days. ₹100/- per day of delay beyond T + 5 days.",
  ),
  card_online: r(
    "card_online",
    "2(c)",
    "Card Not Present (e-commerce)",
    "Account debited but confirmation not received at merchant's system.",
    5,
    "Auto-reversal within T + 5 days. ₹100/- per day of delay beyond T + 5 days.",
  ),
  imps: r(
    "imps",
    "3(a)",
    "Immediate Payment System (IMPS)",
    "Account debited but the beneficiary account is not credited.",
    1,
    "If unable to credit to beneficiary account, auto reversal (R) by the Beneficiary bank latest on T + 1 day. ₹100/- per day if delay is beyond T + 1 day.",
  ),
  upi_p2p: r(
    "upi_p2p",
    "4(a)",
    "UPI transfer of funds to a person",
    "Account debited but the beneficiary account is not credited (transfer of funds).",
    1,
    "If unable to credit the beneficiary account, auto reversal (R) by the Beneficiary bank latest on T + 1 day. ₹100/- per day if delay is beyond T + 1 day.",
  ),
  upi_merchant: r(
    "upi_merchant",
    "4(b)",
    "UPI payment to a merchant",
    "Account debited but transaction confirmation not received at merchant location (payment to merchant).",
    5,
    "Auto-reversal within T + 5 days. ₹100/- per day if delay is beyond T + 5 days.",
  ),
  aeps: r(
    "aeps",
    "5(a), 5(b)",
    "Aadhaar Enabled Payment System, including Aadhaar Pay",
    "Account debited but transaction confirmation not received at merchant location, or beneficiary account not credited.",
    5,
    "Acquirer to initiate \"Credit Adjustment\" within T + 5 days. ₹100/- per day if delay is beyond T + 5 days.",
  ),
  apbs: r(
    "apbs",
    "6(a)",
    "Aadhaar Payment Bridge System (APBS)",
    "Delay in crediting beneficiary's account.",
    1,
    "Beneficiary bank to reverse the transaction within T + 1 day. ₹100/- per day if delay is beyond T + 1 day.",
  ),
  nach: r(
    "nach",
    "7(a), 7(b)",
    "National Automated Clearing House (NACH)",
    "Delay in crediting beneficiary's account or reversal of amount, or account debited despite revocation of the debit mandate.",
    1,
    "Beneficiary bank to reverse the uncredited transaction within T + 1 day. ₹100/- per day if delay is beyond T + 1 day.",
  ),
  wallet_onus: r(
    "wallet_onus",
    "8(b)",
    "Prepaid wallet or card, on-us transaction",
    "Beneficiary's PPI not credited, or PPI debited but transaction confirmation not received at merchant location.",
    1,
    "Reversal effected in Remitter's account within T + 1 day. ₹100/- per day if delay is beyond T + 1 day.",
  ),
};

export const RULE_IDS = Object.keys(RULES) as RuleId[];

export const FRAMEWORK_START = "2019-10-15";
export const DIRECTIONS_DATE = "2026-12-24";

export interface Citation {
  short: string;
  full: string;
  url: string;
  suoMotoPara: string;
}

const DIRECTIONS_2026: Citation = {
  short: "RBI (Digital Payments - Customer Protection) Directions, 2026, para 4 and Table 1",
  full: "Reserve Bank of India (Digital Payments - Customer Protection) Directions, 2026, RBI/DPSS/2026-27/484, CO.DPSS.POLC.No.S992/02-10-006/2026-27 dated December 24, 2026, paragraph 4 and Table 1",
  url: "https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13807",
  suoMotoPara: "paragraph 4.8",
};

const CIRCULAR_2019: Citation = {
  short: "RBI circular DPSS.CO.PD No.629/02.01.014/2019-20 of 20 September 2019 (Annex), now paragraph 4 and Table 1 of the RBI (Digital Payments - Customer Protection) Directions, 2026",
  full: "RBI circular RBI/2019-20/67, DPSS.CO.PD No.629/02.01.014/2019-20 dated September 20, 2019 (Harmonisation of Turn Around Time and customer compensation for failed transactions using authorised Payment Systems), in force on the transaction date and carried over unchanged into paragraph 4 and Table 1 of the Reserve Bank of India (Digital Payments - Customer Protection) Directions, 2026 (RBI/DPSS/2026-27/484, December 24, 2026)",
  url: "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11693&Mode=0",
  suoMotoPara: "paragraph 5 of the circular (paragraph 4.8 of the Directions)",
};

/** Which instrument was in force on the transaction date (ISO yyyy-mm-dd). */
export function citationFor(txnDate: string): Citation {
  return txnDate < DIRECTIONS_DATE ? CIRCULAR_2019 : DIRECTIONS_2026;
}

export const SUO_MOTO_QUOTE =
  "Wherever financial compensation is involved, the same shall be effected to the customer's account suo moto, without waiting for a complaint or claim from the customer.";
