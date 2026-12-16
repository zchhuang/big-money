# 2026-12-16 — A standard set of categories the owner oversees (w11-standard-categories)

- **Task:** the owner wanted a stable set of categories to build on, under
  their control. W11, on `claude/w11-standard-categories`.
- **Changes:** Settings > Categories; the set, its suggestions and its plan in
  `shared/categorization/standard-set.ts`; one undoable handler,
  `categorization-apply-standard-set`. No schema change.
- **Decisions:** L042.
- **Checks:** in the PR.
- **Not verified:** a real budget, Late mode.
- **Limits:** destinations are suggested by name only. Notes, goals and what
  Review learned on a device do not follow a merged category. The list is not
  locked: categories can still be added in Budget.
