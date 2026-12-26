import { RULE_IDS, RULES } from "@/lib/rules/table";

/** Shown before a run: the rule itself, so the empty state teaches something. */
export function RuleTable() {
  return (
    <section aria-labelledby="rule-h">
      <h2 id="rule-h" className="font-serif text-xl font-semibold leading-snug">
        The rule most people have never been told
      </h2>
      <p className="mt-2 max-w-prose text-sm leading-relaxed">
        When money leaves your account and the payment fails, the bank has a fixed number of days to return it. After that it owes you ₹100 for every extra day,{" "}
        <q className="font-serif italic">suo moto, without waiting for a complaint or claim from the customer</q>. Banks rarely pay it unasked.
      </p>
      <table className="mt-4 w-full border-t border-ink text-left text-[13px]">
        <thead>
          <tr className="label border-b border-rule">
            <th scope="col" className="py-2 pr-3 font-normal">
              Payment
            </th>
            <th scope="col" className="py-2 text-right font-normal">
              Money back within
            </th>
          </tr>
        </thead>
        <tbody>
          {RULE_IDS.map((id) => (
            <tr key={id} className="border-b border-rule align-top">
              <th scope="row" className="py-2 pr-3 font-normal">
                {RULES[id].system}
              </th>
              <td className="py-2 text-right font-mono whitespace-nowrap">
                {RULES[id].tatDays} {RULES[id].tatDays === 1 ? "day" : "days"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        Source:{" "}
        <a className="underline underline-offset-2" href="https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13807" target="_blank" rel="noreferrer">
          RBI (Digital Payments - Customer Protection) Directions, 2026
        </a>
        , paragraph 4 and Table 1, which replaced the{" "}
        <a className="underline underline-offset-2" href="https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11693&Mode=0" target="_blank" rel="noreferrer">
          2019 circular
        </a>{" "}
        with the same deadlines. Days are calendar days counted from the date of the transaction.
      </p>
    </section>
  );
}
