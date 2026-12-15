# 2026-12-15 — Detect recurring payments automatically (w4-automatic-detection)

- **Task:** W4.3 M1, the owner's request that detection be automatic. Branch
  `claude/w4-automatic-detection`. Decision L031; M2 and M3 are planned in
  ROADMAP.md (W4).
- **Changes:** `detection.ts` runs the existing scan after imports and once a
  day, keeps the result on the device, and answers `schedule/suggestions`.
  Schedules and its navigation entry show the count; a button on the page opens
  the existing review window, which the phone can now reach too. Dismissals are one synced
  preference each.
- **Faster scan:** each account's history is read once and matched in memory.
  On an invented budget of 58,362 transactions in 8 accounts over 10 years:
  36–44 s before, 1.3 s after. Results were identical to the old code (with the
  weekday fix in both) on five invented budgets.
- **Bug fixed:** the 1st/3rd and 2nd/4th weekday patterns used today's weekday.
- **Also fixed, as asked before review:** the 2nd/4th pattern started
  eight months back where 1st/3rd starts eight weeks back, so it missed newer
  series; and series that stopped are no longer suggested. The comparison above
  was made before these two changes.
- **After review:** one-time schedules no longer hide a live series; rows dated
  in the future are left out of the stopped check; a stopped series no longer
  hides another amount at the same merchant, and is also held to the rhythm its
  last charges had; saved suggestions follow merged payees and drop closed
  accounts. A future-dated row still moves the scan's own window, as before, so
  it can hide weekly and monthly series until that date.
- **E2e runs:** the background triggers are off when `isPlaywright`, or the
  count would appear partway through unrelated screenshots. Those tests call
  `schedule/discover`, which updates the count.
- **Checks:** see the PR's Testing section.
- **Limits:** not run against a live Plaid connection. A price change of more
  than 7.5% is suggested as a new series until M3. The count is not shown in
  Settings when Schedules is hidden from the menu.
