# 2026-12-17 — One-press "Add to budget" (claude/one-press-add-to-budget-9e186a)

- **Task:** a connected card showed nothing, because a new bank account goes
  nowhere until someone opens a small disclosure. The owner approved a button.
- **Changes:** `components/banksync/`: `accountsToAdd.ts` decides which accounts
  and when to ask, `useAddToBudget.ts` runs the press, `AddToBudgetNotice.tsx`
  and `AddToBudgetResult.tsx` show it. `useFinancialAccounts` gained `addNew`.
- **Decisions:** L055.
- **Fixed on the way:** `useSyncAndDownloadMutation` took the accounts from the
  last render, so one just created did not sync. It reads them when it runs, and
  says how it ended (`synced`, `busy`, `nothing-mapped`, `failed`). Mapping and
  syncing also refresh what Wealth and the accounts list had cached, which
  otherwise showed a new account as 0.00 and "by hand".
- **Checks:** in the PR. Tried on a throwaway server with invented accounts and
  the Plaid answers stubbed.
- **Not verified:** a real bank, and late transactions outside the unit tests.
- **Limits:** an account left out on purpose keeps its line and Normal button,
  as the server does not record that choice apart from the default.
