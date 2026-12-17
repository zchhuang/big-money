# 2026-12-16 — Categorize says why it left each row (review-left-reasons)

- **Task:** the owner was told "27 have no suggestion" with one sentence for
  every possible reason, so neither they nor we could tell what to do.
- **Changes:** `whyLeft` in `reviewQueueModel.ts` is the one place that names
  the reason a row has no suggestion. The message after Categorize, in Review
  and on an account, counts the rows for each reason. Only display changed.
- **Decisions:** none.
- **Checks:** in the PR.
- **Not verified:** what left the owner's 27 rows; the server log (W8.4) will
  tell once it is deployed.
- **Remaining:** act on that cause.
