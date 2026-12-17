# 2026-12-17 — Adding a suggested category keeps the others (keep-category-suggestions)

- **Task:** the owner pressed Add on one category the AI suggested and the whole
  table went away. They also asked to make small name edits while adding.
- **Cause:** the list of categories is part of the question an AI was asked, so
  adding one reopened every row and dropped what it would add, then asked again.
- **Changes:** a category to add that is still missing stands, and is asked
  about again only when Categorize is pressed; it is dropped when another answer
  replaces it (`shared/categorization/review.ts`). A pencil on each row changes
  the name before Add (`NewCategoryRow.tsx`, `standard-set.ts`).
- **Decisions:** a changed name that a category already has uses that category,
  shown again if hidden. A standard category added under another name is marked
  declined on this device, or it would look missing and be suggested again.
- **Checks:** in the PR.
- **Not verified:** a real model's answers.
- **Remaining:** none. One page to manage all categories is separate work.
