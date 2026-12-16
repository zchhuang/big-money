# 2026-12-16 — A setting changed during a reload stays changed (claude/settings-save-race)

- **Task:** the phone Budget test "applies budget template" failed twice in one
  GitHub run: it ticked an experimental setting and the tick was gone.
- **Cause:** opening a Settings page runs `loadPrefs`. A per-budget setting
  saved after the load had read the old values, but before it stored them, was
  overwritten on screen. The saved value was right. Device-wide settings were
  guarded against this already; per-budget ones were not.
- **Change:** `saveSyncedPrefs` counts as a save too, so the load reads again.
- **Checks:** a unit test that fails without the fix.
- **Left:** nothing.
