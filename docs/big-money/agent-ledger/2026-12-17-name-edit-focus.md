# 2026-12-17 — Focus after changing a suggested category's name (name-edit-focus)

- **Task:** the test for changing a suggested category's name failed at random.
- **Cause:** focus went back to the pencil a frame later, so it could be taken
  from a field opened in between, and what was typed was lost.
- **Changes:** focus returns at once (`NewCategoryRow.tsx`); the test checks it.
- **Checks:** in the PR.
- **Remaining:** none.
