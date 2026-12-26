# Public SMS corpus (not ours)

`indian-payment-sms.json` is the "SplitEasy Indian payment SMS corpus" v0.2.0 from
[skyaara/indian-payment-sms-dataset](https://github.com/skyaara/indian-payment-sms-dataset) at commit `ef81c756`, licensed CC BY 4.0. It is copied here unchanged.

It has 172 synthetic bank, UPI, card, wallet and ATM messages with the authors' own labels (amount, account or card last four digits, reference number, kind). We did not write the messages or the labels.

`tests/public-corpus.test.ts` uses those labels to check two pieces of Harjana's code on every CI run:

- the amount reader the evidence validator relies on finds the labelled transaction amount;
- the browser redactor removes every labelled account number, card number and reference.

`evals/reading.mts` uses the same labels to score how well the model reads message kinds.
