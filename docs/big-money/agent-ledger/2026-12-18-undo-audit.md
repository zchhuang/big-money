# 2026-12-18 — Undo and redo audit (claude/eager-joliot-8c1200)

- **Task:** the owner asked to make sure undo and redo are set up across the
  app. Audited every change a person can make, computer and phone, including
  what lives only on the server. The table is `docs/big-money/UNDO.md`.
- **Changes:**
  - `loot-core/src/server/undo.ts`: a change that is not on the undo stack (a
    Review decision, a sync, another device) ends what can be redone. Redo used
    to write the undone change's values over it. Undo and redo mark their own
    writes (`applyingUndo` in the mutator context) so they keep the stack.
  - `categorization-automatic-confirm` ("Looks right") is `undoable`: it only
    takes rows off a list kept in synced preferences.
  - Money owed: marking, paying back and "Not owed" show an Undo message, at
    every width. The phone had no way to undo them.
- **Decisions:** "Change" in Categorized for you stays off the app's stack: it
  writes Review's on-device journal, which the app's undo cannot reach. No
  server-side Undo buttons: the risky removals need confirmations, which change
  behavior and are listed in UNDO.md for the owner.
- **Checks:** `undo.test.ts` (redo after a non-undoable change) and the "Looks
  right" undo test both failed before their fixes. E2E: keyboard undo, redo,
  undo on a budget amount; money owed Undo on desktop (Paid back) and phone
  (mark).
- **Limits:** the phone still has no gesture or redo; Actual has none. Review's
  Cmd+Z prefers the queue's last change from the visit. AGENTS.md is at its
  200-line limit, so UNDO.md is not linked from Where to Look.
