# 2026-12-17 — Connected accounts join the budget by themselves (claude/accounts-join-by-themselves)

- **Task:** the owner asked for connected accounts to count without a press. It
  builds on the button (2026-12-17-add-to-budget.md).
- **Server:** `financial_accounts_left_out` (migration `1798500000000`) records
  who is kept out. The account list gained `leftOut` and `undecided`, `/map`
  gained `onlyUndecided`, and `/unmap` accepts an account that is not mapped.
- **App:** in `components/banksync/`, `useAutomaticAdd.ts` adds undecided accounts
  and `AddToBudgetProvider.tsx` runs it app-wide. `accountsToAdd.ts` decides
  which accounts and when to ask, `useAddToBudget.ts` adds, brings transactions
  in and takes back, `AddToBudgetNotice.tsx` and `AddToBudgetResult.tsx` show it.
- **Wealth:** "Needs attention" no longer asks about an account kept out on
  purpose. The total still says it is not counted.
- **Decisions:** L055.
- **Fixed on the way:** if the server's answer to making an account is lost, the
  app reads the mapping back and finishes, so no mapping is left to nothing.
- **Checks:** in the PR. Tried on a throwaway server with invented accounts and
  the Plaid answers stubbed.
- **Not verified:** a real bank, and two devices at once outside the server's
  tests.
- **Limits:** a "Don't import" from before this, and an account unmapped before
  it imported anything, cannot be told from no choice, so they are added once.
