# 2026-12-18 — Review becomes a lane on Accounts (claude/admiring-austin-76b9ce)

- **Task:** the owner felt Review was not really separate from an account's
  transactions. Three directions were mocked up (A: Review as a filter of the
  table; B: a review lane beside the full table; C: the table becomes the
  queue). The owner chose B, with Accounts as the phone tab, Review's undo on
  the app's own, and Accept in every account's table.
- **Changes:**
  - `loot-core/src/server/undo.ts`: an undo step can carry an action
    (`appendUndoAction`) for work outside the tables; undo and redo run it
    after writing the messages. `categorization/journal-undo.ts` and
    `service.ts` use it so Review's journal follows the app's undo: approve,
    dismiss, split, apply suggestions and Change are `undoable`.
  - `ReviewQueuePage` became `ReviewLane` ("Needs you"), docked beside every
    account page from 1800px (440px, 560px from 2300px) and a drawer below
    that, from "Needs you" in the account header. It lists one account's
    transactions on its page, every account's elsewhere. Its own Undo button
    and journal undo key are gone: `z` is the app's undo.
  - Pairing (`ReviewPair.tsx`): a transaction in both the lane and the table
    shares the keyboard cursor's 1px Bullion ring, from either side.
  - Accept after "Food ? check" in every account's table
    (`CategoryToCheck`, `useAcceptSuggestion`).
  - The table refetches when Review's summary changes: it reads only remote
    syncs again, so a lane choice or Accept left the row stale (found by the
    new e2e test).
  - Navigation: no Review tab or page. `/review` redirects to the lane (phone:
    `/accounts/to-review`). The phone bar is Wealth, Budget, Accounts (opens on
    all transactions, with the to-review count), More. Accounts has a To
    review tab on a phone.
- **Decisions:** transfers and refunds keep their own Undo (they live on the
  Big Money server). A saved menu with `review` loses it. Accept is in the
  desktop table only; the phone has To review.
- **Checks:** see the PR. New tests: undo actions in `undo.test.ts`, the
  journal following undo/redo in `service.test.ts` (both fail with
  `appendUndoAction` disabled), lane pairing (fails with pairing disabled),
  Accept, the redirect, and the e2e lane journey (docked, Accept, Cmd+Z,
  Cmd+Shift+Z, drawer).
- **Limits:** the ring on a table row is subtle; a lane card for a row not yet
  loaded in the table cannot scroll it. "Change" in Categorized for you as one
  step is not covered by its own test. Docs: DESIGN.md, CATEGORIZATION.md,
  UNDO.md, APP_LINKS.md. Evidence: `docs/pr-evidence/review-lane/`.
