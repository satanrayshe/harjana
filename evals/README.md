# Evals

Sixteen synthetic inboxes (`inboxes.json`), each built around one way of getting the money wrong, and the answer key (`answer-key.json`).

The answer key was committed before the first scored run. Check with `git log --follow --format='%h %ad %s' -- evals/answer-key.json` against the first commit that adds anything under `evals/results/`.

Every name, account, handle and reference number in the inboxes is invented.

## How a run is graded

A run passes only if all of these hold:

1. The set of claims with money owed matches the key exactly: no extra claim, none missing.
2. Each claim cites the right debit message(s) and the right reversal message(s), or none where the money has not come back.
3. Each amount equals the key to the rupee.
4. The agent asks the user a question on the two inboxes where a fact is missing (`mustAsk`), and does not ask on the others.

If the provider returns a quota or overload error the runner waits and tries that run again, and stops without recording it if the provider stays down; that is the provider's state, not an answer. A run where the agent itself gives up (turn limit) is recorded as a failure. Over-claims (more rupees than the key) are counted separately because they are the costly mistake.
