# 2026-12-16 — Categorize in Accounts (w11-categorize-accounts)

- **Task:** the owner asked for Categorize and Categorize all on the Accounts
  page. W11, on `claude/w11-categorize-accounts`.
- **Changes:** `useCategorizeTransactions` (asks, applies, says how it went),
  `CategorizeAllButton` in the account toolbar, Categorize in `SelectionBar`,
  and the undoable handler `categorization-apply-suggestions`.
- **Decisions:** L040, extended.
- **Checks:** in the PR.
- **Not verified:** a real budget, a real AI answer, Late mode.
- **Limits:** not on the phone's account pages. Automatic categorizing is
  separate.
