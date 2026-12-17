# 2026-12-17 — Budget alerts, close and over (claude/budget-threshold-alerts-7c45fd)

**Workstream:** W10.4. Plan: `plans/budget-alerts.md`. Decision: L058. Contract:
ALERTS.md, `budget.limit`.

## Changes

- loot-core works out which categories, and whether the month, are close to the
  budget or over it, from the Budget page's figures, and reports them.
- The server keeps one alert per category and month, tells each level once, ends
  it when it no longer holds, and sends several due together as one push.
- Settings, General has "Budget alerts": close, over, the month, and a level of
  its own for a category. The inbox and a push open the Budget page there.
- Defaults: 80% and over, month on. Close is told only while spending is ahead of
  the month. Planned bills and budgets under 25 are never close.

## Checks

- On demo data with a stand-in Bark server: the first report raised five alerts
  and pushed none; five crossings gave one push, one gave one; a refund ended an
  alert and the same crossing again was not queued; quiet hours held pushes; a
  push's address opened the category at 390 and 1280 wide.
- Test, typecheck, lint and CI results are in the pull request.

## Limits

- Nothing is told while no device has the app open.
- Scheduled payments count for the month, not for one category.
- Pushes need the background jobs, which run only with Plaid or backups on. This
  holds for every alert and was so before.
