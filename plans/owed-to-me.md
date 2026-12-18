---
slug: owed-to-me
status: done
created: 2026-12-17
---

# Mark transactions as owed to me

## Purpose

The owner pays for things that others pay back over Venmo, and wants to see
what is still owed and by whom, without changing any balance or the budget.

## Requirements

- Mark one transaction as owed back: who, how much, how they pay (Venmo).
- Only money owed to the owner.
- Record repayments, including part of one.
- A filter on the Accounts page, desktop and phone, and a page of its own.

## Decisions

1. **Where it is stored.** A synced `money_owed` table keyed by the
   transaction's id (L060). Rejected: a `#owed` tag (no people or amounts) and
   columns on `transactions` (every importer writes them).
2. **Money.** Tracking only: nothing reads it for balances or the budget.

## Milestones

### 1. Record and filter

- Change: the table, `server/money-owed/`, `shared/money-owed.ts`, the
  "Owed to me" check in the filters, the row's words, the dialog.
- Verification: `yarn workspace @actual-app/core run test money-owed`,
  `checks.test.ts`, `e2e/money-owed*.test.ts`.

### 2. The page

- Change: `/owed`, by person, with Paid back and Edit; in "…" and app search.
- Verification: the e2e tests above, and screenshots at 390, 1440, 2560 and
  3440 in both modes.
