# 2026-12-17 — Tidy names already there, and Rename all (claude/payee-names-rename-all-fb2c69)

- **Workstream:** W3, merchant cleanup, with W11.
- **Owner's report:** names were not tidied automatically, and they want a
  Rename all button.
- **Cause:** not a fault but a limit. L046 tidied only payees made after it, so
  a budget with its history already imported saw no change. AI names wait behind
  Suggest names. The same demo rows kept the bank's wording in a build of
  `4a6884903` with the setting on.
- **Change:** L056. Existing payees are tidied when the budget opens, on the
  device, with their own Undo. Rename all is on the Payees page, on the phone
  too.
- **Limits:** tidying cannot work out short names or cut cities; that takes AI,
  which still needs a press. Payees that would share a name wait for Rename all.
  No real model was asked. Review and account pages have no button.
- **Checks:** `server/payees/automatic-names.test.ts`,
  `components/payees/RenameAll.test.tsx`, `hooks/useTidyPayeeNames.test.tsx`,
  `e2e/payees.test.ts`; the rest are in the PR.
