# 2026-12-16 — Categorize new transactions automatically (w11-auto-categorize)

- **Task:** the owner asked for a setting to categorize by AI by default. W11,
  on `claude/w11-auto-categorize`.
- **Changes:** `server/categorization/automatic.ts` (the runs, their list and
  undo), `categorizeArrivals` in the review service, `addedIds` in a bank sync's
  result, `useCategorizeArrivals`, the settings row, and Categorized
  automatically in Review.
- **Decisions:** L044. L040's rejected option is marked as amended.
- **Checks:** in the PR.
- **Not verified:** a real bank sync, a real AI answer, Late mode.
- **Limits:** rows added while deciding something in Review are not categorized
  automatically; they wait in the queue.
