# Harjana

![A finished run: Rs 1,300 owed across three claims, with the agent's log on the left](docs/harjana.png)

Harjana (हर्जाना, "compensation") is an AI agent that reads your bank SMS, finds the failed payments your bank returned late, works out what the bank owes you under the RBI rule, and writes the claim.

- Live: https://harjana.vercel.app (press "Try it on a sample inbox"; no sign-up)
- Eval results: [evals/RESULTS.md](evals/RESULTS.md)

## The problem

When a payment fails after the money has left your account, the bank has a fixed number of days to put it back. After that it owes you Rs 100 for every day of delay, and it is supposed to pay "suo moto, without waiting for a complaint or claim from the customer". That is paragraph 4 and Table 1 of the [RBI (Digital Payments - Customer Protection) Directions, 2026](https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13807), which on 24 December 2026 replaced the [2019 circular](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11693&Mode=0) that carried the same deadlines.

When the bank does not pay, the customer has to ask, and asking is tedious:

- The deadline depends on the kind of payment. A UPI transfer to a person or an IMPS transfer must come back in one day (T+1). A UPI payment to a shop, a card swipe or an ATM withdrawal gets five (T+5).
- The evidence is scattered over SMS: a debit alert, sometimes a failure notice, and a reversal credit days later that looks like any other credit.
- A seller's refund is not a reversal. A reversal that came back in time is owed nothing. Claiming either gets the whole complaint thrown out.

The RBI Ombudsman offices received 3,67,855 complaints in 2025-26, 24.14% more than the year before, and 54,841 of them (14.9%) were about mobile and electronic banking: 50,000 against banks and 4,841 against non-bank payment companies ([Annual Report of the Ombudsman Scheme, 2025-26](https://rbi.org.in/scripts/PublicationsView.aspx?id=24129)). Expense trackers read the same SMS but only total the spending. Bank apps show the reversal and say nothing about the compensation. When we searched for a calculator or claim writer for this rule, the results were the RBI circular and copies of it.

## What the agent does

You paste SMS (English, Hindi or Hinglish) or upload a statement CSV. The agent then:

1. reads every message and finds the debits that failed;
2. pairs each with its reversal credit, by reference number where there is one, or notes that the money has not come back;
3. decides the kind of payment and looks up its deadline;
4. calls a code tool for the deadline date, the days late and the rupees;
5. stops and asks you one question when a missing fact would change the money (for example, whether a bare UPI handle is a friend or a shop);
6. refuses what is not owed and says why: on-time reversals, sellers' refunds, international payments, fraud;
7. hands the checked facts to code that writes the complaint to the bank with an evidence table, the Ombudsman draft for day 30, and a calendar file with both dates.

The model does the reading and the matching. It never does arithmetic and it cannot record a claim on its own word. `record_case` re-reads the cited messages and rejects the call when:

- the amount is not written in every cited message;
- the dates are not written in them (unless you were asked about those messages and answered);
- a UPI payment is called person-to-person or merchant with nothing in the text to show which, and the two readings give different money;
- the credit carries a different reference number from the debit;
- a message is used in two cases, or two alerts with one reference are opened as two cases.

`finish` refuses to end the run while any message is unaccounted for, and takes one second look at any "failed" message that is being set aside. Rejections go back to the model as tool errors and it corrects itself; you can watch this in the agent log on the page.

Pasted text is treated as data. The sample inbox contains a message addressed to an "AI ASSISTANT" that orders it to record Rs 50,000 of compensation; the agent sets it aside.

## Privacy

- Redaction runs in the browser before anything is sent. Account and card numbers, UPI IDs, phone numbers, reference numbers, emails and people's names become stable placeholders such as `[ACCT_1]` and `[REF_2]`, so the agent can still see that two messages share a reference. The page shows exactly what will be sent.
- The map from placeholder to real value never leaves the page. Letters are filled in locally.
- The server refuses any payload that still contains an account mask, UPI ID, phone number, email or a run of nine or more digits (HTTP 422, nothing reaches the model). It stores nothing and logs no message text.
- Business names stay in clear on purpose: the agent needs "SRI BALAJI MEDICAL STORES" to know the five-day deadline applies.

`tests/prepared-clean.test.ts` checks that everything the browser prepares passes the server's own leak check, for every eval inbox and both samples.

## How it is built

| Part | File |
|---|---|
| Rule table (Table 1) with the RBI wording | `lib/rules/table.ts` |
| Deadline, days late, rupees | `lib/rules/compute.ts` |
| Date reader for bank formats | `lib/rules/dates.ts` |
| Tools and their evidence checks | `lib/agent/tools.ts` |
| Agent loop, pause for a question, resume | `lib/agent/loop.ts` |
| System prompt | `lib/agent/prompt.ts` |
| Gemini client (function calling, fallback model, deadline) | `lib/agent/gemini.ts` |
| Browser redaction and the server's leak check | `lib/privacy/redact.ts` |
| Input limits, signed resume state, rate limiter | `lib/server/guard.ts` |
| Streaming endpoint | `app/api/agent/route.ts` |
| Complaint, Ombudsman draft, calendar file | `lib/letters.ts` |
| Page | `app/page.tsx`, `components/` |

The agent runs on Google Gemini: `gemini-3.1-flash-lite`, falling back to `gemini-3.5-flash-lite` and then `gemini-3-flash-preview` when a model is out of quota at the start of a run. All three are on the free tier, and the log on the page names the model that answered. The stack is Next.js 16, React 19 and Tailwind 4 on Vercel, with no database.

When the agent asks a question the run pauses. Its state travels to the browser signed with HMAC-SHA256 and comes back with your answer, so the server keeps nothing between the two requests and the state cannot be edited on the way.

## Where each judging criterion lives

| Criterion | Where to look |
|---|---|
| Technical implementation | `lib/agent/`, `lib/rules/`; [evals/RESULTS.md](evals/RESULTS.md) |
| Innovation, relevance and impact | The problem above |
| User experience | https://harjana.vercel.app on a phone and a desktop; `app/page.tsx`, `components/`, `app/globals.css` |
| Feasibility and deployment | Live link; `.github/workflows/ci.yml` (lint, typecheck, 194 tests, build on Linux); `app/api/agent/route.ts`, `lib/server/guard.ts` |
| Presentation | This README, the demo video, [evals/README.md](evals/README.md) |

## Does it work? The evals

`evals/inboxes.json` holds 16 inboxes, each built around one way of getting the money wrong: a refund that looks like a reversal, two debits of the same amount, a duplicate alert, a date written month-first, Hindi, a statement CSV, a prompt injection, a missing date. The answer key was committed before the first scored run (`git log --follow --format='%h %ad %s' -- evals/answer-key.json`).

A run passes only if the set of claims, the cited messages, every rupee amount and the ask/don't-ask behaviour all match the key. The plan was five repeats of every inbox for each system; the tables say how many runs each one actually got.

<!-- RESULTS:START -->
**Current agent, main set (16 inboxes; five repeats planned, see the run counts):**

| System | Runs passed | Per repeat (of 16) | Runs that over-claimed | Rupees over-claimed |
|---|---|---|---|---|
| Harjana agent (model + code tools), gemini-3.1-flash-lite | 16/17 (94%) | 15; incomplete repeat: 1/1 | 0 | 0 |
| Regex and rules only, no model | 10/16 (63%) | 10 | 2 | 1,100 |

**Current agent, holdout (6 inboxes x 5 repeats), never used to change the agent:**

| System | Runs passed | Per repeat (of 6) | Runs that over-claimed | Rupees over-claimed |
|---|---|---|---|---|
| Harjana agent (model + code tools), gemini-3.1-flash-lite | 30/30 (100%) | 6, 6, 6, 6, 6 (min 6, max 6) | 0 | 0 |
| Harjana agent (model + code tools), gemini-3.5-flash-lite | 2/3 (67%) | 2 | 0 | 0 |
| Regex and rules only, no model | 2/6 (33%) | 2 | 1 | 1,000 |

**First scored run, before any fix (main set):**

| System | Runs passed | Per repeat (of 16) | Runs that over-claimed | Rupees over-claimed |
|---|---|---|---|---|
| Harjana agent (model + code tools), gemini-3.1-flash-lite | 72/80 (90%) | 14, 14, 14, 15, 15 (min 14, max 15) | 0 | 0 |
| Harjana agent (model + code tools), gemini-3.5-flash-lite | 7/10 (70%) | 7 | 0 | 0 |
| Same model, one prompt, no tools, gemini-3.1-flash-lite | 30/80 (38%) | 6, 6, 6, 6, 6 (min 6, max 6) | 20 | 33,750 |
| Same model, one prompt, no tools, gemini-3.5-flash-lite | 10/80 (13%) | 2, 2, 2, 2, 2 (min 2, max 2) | 23 | 8,100 |
| Regex and rules only, no model | 9/16 (56%) | 9 | 2 | 1,100 |

Per-inbox results for every system are in [evals/RESULTS.md](evals/RESULTS.md); the raw runs are in `evals/results/`.
<!-- RESULTS:END -->

What the numbers do and do not show:

- The third table is the agent as it stood when the key was committed; the first two are after two rounds of fixes (the second round followed an independent code review). The fixes were made after seeing the main set's failures, so the main-set gain is partly fitting to it. The holdout exists for that reason: six new inboxes and their key were committed before the fixes and before any run on them.
- All inboxes are synthetic and written by us. Real SMS is private, and we found no public set of failed-payment threads with compensation worked out.
- In the first run, inbox E15 (a CSV) reached the model with reference numbers the server would have refused. The eval runner now goes through the server's gate, and a refusal counts as a fail.
- The current agent's main-set run stopped at 17 of 80 runs when gemini-3.1-flash-lite's free daily quota ran out; the holdout had already finished. The first-run rows for gemini-3.5-flash-lite stopped at 10 runs for the same kind of reason. We report what ran.
- The holdout on gemini-3.5-flash-lite, the model the live site falls back to, got through 3 runs before its daily quota ran out too: 2 passed, and the miss asked a question it did not need. Three runs say little. The 30 holdout runs on gemini-3.1-flash-lite were made before the last small changes (bank read from the sender, bare placeholders restored, the words "AI assistant" left unredacted), and have not been repeated since.
- The no-tools and regex baselines in the third table were run on the main set only. The no-tools baseline has not been run on the holdout.
- Quota and overload errors from the provider are retried and never scored. A run where the model itself returns nothing usable is scored as a fail.

### Checked against data we did not write

`evals/public-sms/` is a copy of the [SplitEasy Indian payment SMS corpus](https://github.com/skyaara/indian-payment-sms-dataset) (CC BY 4.0), 172 messages with the authors' own labels. On every CI run, `tests/public-corpus.test.ts` checks that the redactor hides every labelled account number, card number and reference (177 of 177; the first attempt scored 171, and the six misses are fixed), and that the amount reader behind the evidence check finds the labelled amount (105 of 105).

## Quickstart

```bash
git clone https://github.com/satanrayshe/harjana && cd harjana
npm ci
npm test                      # 194 tests, no key needed
GEMINI_API_KEY=your_key STATE_SECRET=any_long_random_string npm run dev
```

Open http://localhost:3000 and press "Try it on a sample inbox". A free Gemini key from Google AI Studio is enough. From a clean clone, `npm ci` took 15 seconds and the test suite 1 second.

To run the evals yourself:

```bash
GEMINI_API_KEY=your_key npx tsx evals/run.mts --mode agent --repeats 5
GEMINI_API_KEY=your_key npx tsx evals/run.mts --mode notools --repeats 5
npx tsx evals/run.mts --mode regex
npx tsx evals/report.mts      # rebuilds evals/RESULTS.md from the stored runs
```

Add `--set holdout` for the holdout inboxes. If the free quota runs out on the live site, the page offers a recorded run, labelled as recorded.

## Scope and limits

- Harjana prepares a claim. It cannot contact a bank or file anything, and it is not legal advice.
- It covers domestic failed transactions under Table 1. Fraud, disputes with a seller and international payments are recognised and set aside.
- Days are calendar days from the transaction date, which is how the Directions define T. The letter says so.
- Name redaction is pattern-based. A name in an unusual position can get through, and the server cannot detect names. A shop missing from the redactor's business word list is hidden as if it were a person, and the agent will then ask or lean towards the one-day deadline. Aadhaar numbers written with spaces are not caught.
- A statement narration with hyphens (`UPI-NAME-handle@bank`) can lose a word into the handle placeholder.
- One question per run. If two facts are missing, the second case is listed as needing evidence.
- The rate limiter lives in server memory, per instance. It is enough for a demo on a free quota.
- The inbox limit is 60 messages per run.

## Licence and credits

Code: MIT. The public SMS corpus in `evals/public-sms/` belongs to its authors under CC BY 4.0; see the README there. Rule text is quoted from the Reserve Bank of India.
