# 2026-12-17 — Correct categories applied for you, one at a time (claude/correct-applied-categories)

- **Workstream:** W3 (categorization review). Owner's request: "handle
  categorization attempts individually so i can correct them." Choices made with
  the owner: all four gaps (why, change in one step, Categorize results, saved
  categories), a correction counts toward saved categories as a choice does,
  and one list in Review. Plan: `plans/w3-correct-applied-categories.md`.
- **Changes:**
  - `loot-core/src/server/categorization/automatic.ts`: run records carry a
    kind and a reason per transaction (old records still read);
    `confirmAutomatic` drops transactions from their runs.
  - `service.ts`: Categorize (`approve` unseen, `applySuggestions`) and
    automatic categorizing record their runs with reasons; arrivals that a rule
    categorized are recorded as `saved`; `changeApplied` undoes the applied
    category and approves the new one as a choice. New handlers
    `categorization-automatic-confirm` and `-change` (`app.ts`).
  - `owner-rules.ts`: rules run without the transaction's own category, so an
    existing category is not taken for a rule's.
  - Review: "Categorized automatically" became "Categorized for you", with the
    reason, the category as a Change button, Looks right and Undo per row and
    run, and keys (j/k, Enter/c, a, d). The category menu gives focus back to
    the list it was opened from.
  - Docs: CATEGORIZATION.md (Categorized for You), DESIGN.md (Review Queue),
    ARCHITECTURE_LEDGER L062, release note.
- **Checks:** `vitest --run src/server/categorization src/shared/categorization`
  in core (99 passed, before the last UI change); `vitest --run
  src/components/review` in web (111 passed); `yarn typecheck`, `yarn lint:fix`
  clean. The saved-arrivals test fails without the owner-rules fix, and the
  focus test fails without the focus fix (both run red, then restored).
  Exercised on a throwaway server (ports 5047/3041, own data folder, demo
  budget with invented payees; port 5006 untouched): base code's Categorize and
  saved categories listed nothing; on the branch both are listed with reasons;
  Enter + menu changed one, `a` kept the next without re-focusing, `d` sent one
  back to the queue.
- **Not checked:** an AI-suggested run in the app (no AI on the test server;
  covered by unit tests); Late mode (no colors added); DESIGN.json not
  regenerated.
- **Limits:** Change is two writes; the queue's Undo of a change leaves the row
  uncategorized. A saved category undone is offered again by the queue as
  "matches your rule".
