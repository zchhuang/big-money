# 2026-12-12 — Keep the server menu on screen while a sync runs (`claude/server-menu-survives-sync`)

- **Workstream/branch:** self-hosted follow-up (e2e stability after #81 and
  #85); `claude/server-menu-survives-sync`, from main 96c530031, with main
  f762cddc1 merged in.
- **Problem:** `e2e/accounts-auth.test.ts:35` timed out on GitHub CI (#77 and
  #93, Functional shard 1/3) waiting for "Invite someone" after clicking
  "Server online". The CI screenshot shows "Server online" with no menu.
- **Cause, an app bug:** `LoggedInUser` set `loading` on every sync `start`,
  which swapped the status button, and its menu if open, for
  "Connecting...". A newly opened budget syncs right after it shows, the
  moment the test (or a person) clicks the button; on a slow runner the
  click landed on "Connecting..." and no menu opened.
- **Change:** a sync start no longer touches `loading`; "Connecting..." shows
  only while the user is first loaded.
- **Checks:** fail-first `LoggedInUser.test.tsx` (without the fix there is no
  "Server online" button while a sync runs). The e2e failure did not
  reproduce locally even without the fix (host with all 18 cores loaded:
  20/20 passed; docker on 1 CPU, 2 workers, with app tests alongside: 12/12),
  so the e2e evidence is the CI screenshot.
- **Remaining:** `e2e/settings.test.ts:74` ("keeps the global CSS override
  readable after switching themes") timed out on #78 (shard 3/3, both
  attempts), a different cause. The trace shows the theme installer closing
  by itself just after it opened, and in the first attempt the applied CSS
  was lost too; there was no page reload. A sync ran just before (after the
  Late/Normal theme switches). Hypothesis, unproven: a sync that applies
  `prefs` changes makes the app reload prefs (`sync-events.ts` →
  `loadPrefs`), and that reload remounts the settings section or overwrites
  the just-saved global pref, which closes the installer (its open state is
  local to `ThemeSettings`).
