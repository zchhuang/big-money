# 2026-12-16 — Create a category where one is chosen (create-category-in-menus)

- **Task:** the owner wanted it to be easier to add categories from the menus
  that use them. W3 and W11, on `claude/add-category-in-menus-07c902`.
- **Changes:** `canCreate` on `CategoryAutocomplete` and the
  `category-autocomplete` modal; the offers in
  `components/autocomplete/createCategoryItems.ts`; the naming and group rules
  in `loot-core/src/shared/categorization/new-category.ts`; menu steps
  (`nextStep`, `isNew`) in `Autocomplete`. No new handler or schema.
- **Decisions:** off unless a menu asks for it, so filters, rule conditions and
  budget moves never offer it. A standard category that means the typed word is
  offered before the word itself, even one left out of the set on purpose,
  because here the person asks for it. A hidden category blocks its name.
- **Found:** undo takes back the choice first and the category later, as two
  changes. Between them is a step that changes nothing visible, which also
  happens after choosing an existing category in the transaction table.
- **Checks:** in the PR.
- **Not verified:** a real iPhone; Late mode (existing color tokens only).
