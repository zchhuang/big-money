# 2026-12-16 — Tidy names for new payees (claude/tidy-bank-names)

- **Workstream:** W3, merchant cleanup; aliases by hand, after
  `claude/payee-names-last`.
- **Owner's decision:** tidy new names automatically, with a setting (L046).
- **Change:** one lookup decides which payee a bank's name belongs to, used by
  imports, wallet rows and renames. Account search also matches the bank's name.
  Merging payees leaves one automatic category rule.
- **Limits:** for a business Plaid recognized the budget holds Plaid's name, so
  its statement text cannot be searched. The setting is on the desktop Payees
  page only; it applies on every device. Undoing a transfer the owner linked by
  hand still makes a payee with the bank's wording.
- **Remaining:** the bank names behind each payee shown on the Payees page,
  account names on Portfolio and in alerts, suggested names.
- **Checks:** `shared/bank-names.test.ts`, `server/payees/app.test.ts`, the
  browser test in `e2e/payees.test.ts`; the rest are in the PR.
