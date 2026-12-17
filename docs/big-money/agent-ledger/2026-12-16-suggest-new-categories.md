# 2026-12-16 — AI can suggest adding a category (suggest-new-categories)

- **Task:** the owner found categorizing did not work. Every AI call had
  succeeded, but the budget had only the starter categories, so the model
  passed on most rows. They asked for Review to say so and to suggest new ones.
- **Changes:** tasks `categorize` and `categorize-names` version 2 with an
  `addable` list; `newCategory` and `declinedCategories` in the review
  feedback; `categorization-add-category` and `categorization-decline-category`;
  a card and a notice in Review.
- **Decisions:** L053.
- **Found:** a passed-on row and a successful call look the same from outside.
  The diagnostics track covers that.
- **Checks:** in the PR.
- **Not verified:** a real model's choices with the new prompt.
- **Remaining:** the account page and the phone's account list count such rows
  as left, without naming the category. Adding a category from category menus.
