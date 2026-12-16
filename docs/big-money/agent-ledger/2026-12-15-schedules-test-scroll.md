# 2026-12-15 — Stop the full schedules test from scrolling the page (schedules-test-scroll)

- **Task:** test fix, follow-up to W4.3. Branch `claude/schedules-test-scroll`,
  stacked on `claude/hide-reports`.
- **Cause:** the trace of run 49706736499 shows the test clicking "Add new
  schedule" while the previous dialog was still saving. The dialog blocked three
  tries, and on the fourth Playwright scrolls the button to the top edge (61px).
  The app does not move the page.
- **Changes:** the page model's `add()` and `save()` wait for the dialog to go.
- **Checks:** see the PR's Testing section.
- **Limits:** other page models that click right after a dialog are unchanged.
