# 2026-12-25 — The e2e sign-in waits for a slow budget list (claude/release-1.14.0)

- **Task:** Functional shard 3 of the 1.14.0 release PR (#242) failed in
  `global-setup.ts`, before any test ran.
- **Cause:** `AccountAuthPage.switchFile` gave the budget list 5 seconds. When
  the list was slower, its retry right-clicked the name of a budget that had
  already closed and hung there until the 30 seconds were up, even with the
  list on screen.
- **Changes:** it opens the menu only while a budget is open, and otherwise
  waits for the list. Test helper only; the app is unchanged.
- **Checks:** with `/sync/list-user-files` delayed by 8 seconds, the old helper
  failed with CI's error and the new one passed. That throwaway test is not
  committed.
- **Not verified:** why the list was slow on that runner.
