# 2026-12-18 — Property you own, at a value you estimate (property-value)

- **Task:** the owner asked for "a section for rental property with estimated
  value", then "for property ownership": a home, a rental or land counted in
  net worth at a value they update by hand. Branch
  `claude/stoic-franklin-ff55c9`.
- **Owner's choices (2026-12-18):** the small upgrade, not a server source
  like equity (L061) nor a property page; a Property group of its own on
  Wealth; an optional purchase price and date; rent income and expenses left
  for later (L063).
- **Core:** `property` Wealth class in `loot-core/src/shared/wealth/`
  (`wealthModel.ts` guesses it from an off-budget name such as house, condo,
  land or rental; `composition.ts` stacks it after cash), Ask's class names,
  and the synced preference `property-purchase-<id>` in `types/prefs.ts`.
- **App:** `components/wealth/`: the Property label and Teal color, the
  `update-value` dialog (`UpdateValueModal.tsx`, `propertyValue.ts`), its
  Bare "Update" on the balance sheet row (`UpdateValueButton.tsx`) and in Needs
  attention, which used to open the account page. Accounts groups by class, so
  its list and `/accounts/property` follow without code of their own.
- **Checks:** `yarn typecheck` and `yarn lint:fix` clean. Unit suites run
  directly: web 208 files, 2200 passed; core 151 files, 2475 passed (and 15 in
  the web environment); sync-server 168 files, 2771 passed. New tests:
  `wealthModel.test.ts` (property names, choices, loans), `propertyValue.test.ts`
  (adjustment, purchase preference, gain), e2e `wealth.test.ts` "keeps a house
  under Property at the value the owner gives it". Exercised with Playwright on
  a throwaway server on 5007 with its own data in a scratch folder (never
  5006): the demo's House Asset moves to Property, a value of 560,000 adds
  Assets 202,200 and keeps the purchase on reopening. Screenshots in
  `docs/pr-evidence/property-value/`. VRT in Docker: 87 snapshots changed
  (Wealth, and every screen with the account list, where "Other" is now
  "Property"); the full suite passed except the new test and a flaky
  `accounts.mobile` deletion test, then `wealth`, `wealth.mobile` and
  `accounts.mobile` passed 17 of 17 on a fresh server.
- **Bug found by the e2e test:** the dialog first filled in the account's whole
  balance, which counts rows dated after today; it now fills in the balance
  as of today, the figure Wealth shows. Under e2e's pinned clock (2017) a
  purchase date must not be later than that day.
- **Limits and follow-ups:** a property is still made as an off-budget
  account (Add account); a linked mortgage, rent and expenses, and Portfolio
  are not done. The Update value dialog writes no rules and no payee.
