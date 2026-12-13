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
- **Follow-up, after this PR's own CI (1e7ddaf2f):** `Visual regression
  (shard 1/3)` failed on the same test, so the menu fix is not the whole
  story. The blob report (the artifact has no trace; its steps, failure
  screenshot and page snapshot) shows a different failure from #77's:
  "Server online" opened the menu and "Invite someone" was clicked (0.16 s),
  then the "Invite someone" heading never came (56 s wait). At the timeout
  the budget screen is still up, "My budget" in the header and an empty body;
  #77's screenshot had the budget rendered and no menu.
- **Second cause, an app bug fixed in #97:** "Invite someone" closes the
  budget (`resetApp`, then `close-budget`) before going to `/invite`. A
  `loadPrefs` still running from before the close (one starts on a sync that
  touches prefs, and the new budget syncs right after sign-up) finishes after
  `resetApp` and puts the closed budget's prefs back, so the budget screen
  remounts over a backend that is closing: empty body, no invite screen.
  #97 (a7c5e1003) drops a prefs load that began before a reset, with a
  fail-first unit test of this interleaving.
- **Reproduced, deterministic:** a throwaway e2e probe (not committed) opens
  the demo budget, opens the server menu, starts `loadPrefs` and holds it in
  its retry loop with repeated global-prefs saves, clicks "Invite someone",
  then releases the loop. On this branch's build: 20/20 failed, with the same
  screen as CI (budget name, empty body, no invite heading). On #97's build
  (921aa77cc): 20/20 passed. An earlier version that held the loop 1.5 s
  failed only 3/29 on this branch (0/26 on #97): usually the backend had
  finished closing, so the late load failed instead of restoring prefs.
- **What this PR still fixes:** the #77/#93 failure (menu replaced by
  "Connecting..." during a sync), shown by those screenshots and the unit
  test, not reproduced in e2e. The accounts test needs both this PR and #97;
  it runs with `retries: 0`, so either race fails CI.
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
  It also failed on #97's CI (921aa77cc, Functional and Visual regression
  shard 3/3, both attempts), so #97's prefs-load counter does not fix it:
  no budget is closed there. It passed 3/3 locally on #97's build.
