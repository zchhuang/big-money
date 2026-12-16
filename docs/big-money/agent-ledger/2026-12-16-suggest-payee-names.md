# 2026-12-16 — AI suggests payee names (claude/suggest-payee-names)

- **Workstream:** W3 and W11; after `claude/tidy-bank-names`.
- **Owner's decision:** tidying is not enough for shortened names, so AI should
  suggest them. It runs on request, and nothing is renamed without acceptance.
- **Change:** two tasks in the model layer and `POST /inference/suggest-names`;
  `payees-suggest-names` and `payees-apply-names` in `loot-core`; **Suggest
  names** on the Payees page. Rules in INFERENCE.md.
- **Limits:** only payees with a transaction from a linked bank. No real model
  was asked, so how good the names are is unknown. Not on the phone's Payees
  page. Accounts are named by hand.
- **Checks:** `suggest-names-service.test.ts`, `server/payees/suggest-names.test.ts`,
  `SuggestNamesModal.test.tsx`; the rest are in the PR.
