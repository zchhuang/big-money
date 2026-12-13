# 2026-12-12 — Self-hosted PR 1b: an unknown server reads as offline (`claude/self-hosted-1b-no-server-status`)

- **Workstream/branch:** self-hosted migration, PR 1b (after PR 1, #85);
  `claude/self-hosted-1b-no-server-status`, from main f91b55c4b.
- **Decisions (coordinator):** drop the client's `'no-server'` sync status
  and every branch on it; an app that does not know its server is offline.
  Fold in the multitab flake from PR 1a's suite.
- **Changes:**
  - `useSyncServerStatus` returns `'offline' | 'online'`: online only with a
    known server and a signed-in, online user. Branches removed: the "Local
    only" sidebar line, the skip from Add account to the local-account form,
    the local-mode title, note and Cancel button of that form, bank sync
    hidden from the menu and settings (`useSidebarMenu` loses
    `availableItems`/`isItemAvailable`; callers use `items`), the Enable
    Banking and Akahu toggles hidden, the OpenID block hidden, and bank sync
    off in the account header. Before, these also fired for the moment after
    start-up when the server URL had not loaded.
  - Backend error codes named `no-server` (server version, financial and
    bank requests, the error screen) are unchanged: the Node API can still
    run without a server.
  - **Flake root cause, an app bug:** `closeBudget` cleared the UI, then
    waited for the backend; a sync finishing first reloads the budget's
    prefs, so the closed budget stayed on screen. Reproduced in docker under
    load (3 of 8 runs; the trace shows "Closing budget" logged after a sync,
    the screenshot shows the budget). `closeBudget` now clears the UI again
    after the backend closes.
  - #87's server lock is per data dir; `e2e/server/start-server.mjs` gives
    every server its own temporary data dir, so nothing changed there.
- **Checks:** fail-first `useSyncServerStatus.test.tsx` (unknown server gave
  `'no-server'`) and `budgetfilesSlice.test.ts` (prefs reloaded during close
  survived it); typecheck, lint, knip and agent files clean; `yarn test
  --no-cache` success 10, failed 0; e2e 168 passed; full VRT in docker 167
  passed, 1 skipped, no screenshot changed. Stress in docker (multitab file
  `--repeat-each=20`, 4 workers, no retries): the fixed test passed 20 of
  20 (it failed 3 of 8 before). One other multitab test timed out once in
  its setup, before the first sign-in screen showed within its 60 s budget
  under that load; not investigated here.
- **Review fixes:** the sidebar sync line says "Synced" only once a sync of
  the open budget has succeeded ("Offline" or "Not synced yet" before; the
  finished sync is remembered per budget across remounts, in
  `useSyncStatus`). `loadPrefs` drops results from before a `resetApp` via
  a generation in the prefs state, closing the rest of the close race; the
  interleaving test fails without it. Full VRT in docker: 164 passed,
  3 flaky (unrelated, passed on retry), 1 skipped.
- **Remaining:** the multitab setup timeout under heavy load; PR 2 (upload offer), PR 3 (desktop app onto the server,
  desktop e2e and its export-download test), PR 4.
