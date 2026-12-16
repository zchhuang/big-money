# 2026-12-15 — Categorize and Categorize all in Review (w11-categorize-all)

- **Task:** the owner asked for a button that categorizes a transaction, and
  one that categorizes all of them. W11, on `claude/w11-categorize-all`.
- **Changes:** Review has Categorize on each row with no suggestion and
  Categorize all in the header. `categorization-ask-ai` takes an optional
  `only`. "Accept N suggestions" is no longer the primary button, and the
  selection bar's "Categorize", which opens the picker, is now "Choose
  category".
- **Decisions:** L040: a press applies suggestions that were not shown first,
  as one batch with one Undo. What may be sent to a model is unchanged.
- **Checks:** in the PR. Engine, screen and message tests, and a run in a
  browser on the demo budget with the server's AI answers faked.
- **Not verified:** a real Gemini answer.
- **Limits:** rows with no bank record, people and unrecognized businesses
  still need a category by hand. The title bar's "uncategorized transactions"
  link opens the old list, which has neither button.
