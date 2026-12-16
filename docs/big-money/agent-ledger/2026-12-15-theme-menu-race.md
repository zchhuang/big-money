# 2026-12-15 — The theme menu is never blank (claude/theme-menu-race)

- **Why:** the Settings screenshot test failed on an unrelated PR (#141), twice
  with the same picture. The screenshot helper stores the retired theme `auto`.
  Until the preferences next load and correct it, the Theme menu had no option
  for it and was blank, so the result depended on timing.
- **Change:** `useTheme` shows Normal for any theme that cannot be chosen, and
  the helper now expects exactly that.
- **Checks:** `style/theme.test.ts`, and the screenshot tests in the PR.
