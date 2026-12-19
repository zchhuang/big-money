# 2026-12-19 — Budget setup: the write (claude/dreamy-kowalevski-2e1fcb)

- **Task:** track T2 of `plans/w9-3-budget-setup.md` (W9.3, L064): build the
  `budget/setup` handler that PR #209 left as a stub.
- **Changes:** `server/budget/setup.ts` and `setup.test.ts`; a "Budget setup"
  section in `FINANCIAL_DATA.md` lists what is written. Reads all happen
  before one batch (group, categories, both prefs, moved payments, schedules,
  amounts); the yearly schedules' category is set on their rules in a second
  batch inside the same undoable call.
- **Found:** Undo takes a new row away by setting `tombstone`, which the
  `preferences` table does not have, so undoing the first write of any synced
  pref fails with `invalid-schema`. This also affects `preferences/save` for a
  pref never set before; not fixed there. Setup seeds a missing pref with its
  empty value off the undo stack first. Also: a schedule's `_payee` and
  `_amount` are only readable once the schedules app's `trackJSONPaths`
  service runs, so the test starts it.
- **Checks:** `setup.test.ts`, 10 integration tests on real storage, pass; all
  10 fail on the stub, and ignoring `moveExisting` fails the D7 test.
  `yarn typecheck` and `yarn lint:fix` clean. Budget server tests: 240 passed.
- **Not done:** no UI calls it yet (T3). The schedule name is in English, like
  the group and category names.
