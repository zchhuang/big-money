# 2026-12-16 — Review saves a payee's category (w3-saved-mapping)

- **Task:** the owner asked for a saved mapping, so that settled merchants are
  not categorized again. W3, on `claude/w3-saved-mapping`.
- **Changes:** `shared/categorization/mapping.ts` decides,
  `server/categorization/saved-categories.ts` applies, and `setCategoryRule` /
  `undoCategoryRule` in `transaction-rules.ts` hold what category learning did
  inline. `categorization-approve` takes `seen` and returns `saved`.
- **Decisions:** L043.
- **Fixed on the way:** category learning no longer rewrites a "payee is not X"
  rule as if it were X's own.
- **Checks:** in the PR.
- **Not verified:** a real budget, a real AI answer.
- **Limits:** choices are counted per person and device, as Review's feedback
  is. The rule itself syncs.
