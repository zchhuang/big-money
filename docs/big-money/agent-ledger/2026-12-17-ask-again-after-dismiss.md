# 2026-12-17 — Categorize asks again after a dismissal (ask-again-after-dismiss)

- **Task:** the owner pressed Categorize on rows they had dismissed and was
  told each time that they dismissed them; nothing else, and no new category,
  could be suggested. The server log showed rounds with nothing to ask about.
- **Changes:** pressing Categorize opens dismissed and undone rows again and
  asks without the categories turned down for that row
  (`shared/categorization/review.ts`, `server/categorization/service.ts`). A
  dismissed suggestion from the owner's corrections is remembered too.
- **Decisions:** background rounds and automatic categorizing still never ask
  about a dismissed row, nor send the AI what a rule decides. Rows with
  different categories turned down are asked about in separate rounds.
- **Checks:** in the PR.
- **Not verified:** a real model's second choice.
- **Remaining:** none.
