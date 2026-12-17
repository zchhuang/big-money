---
slug: budget-alerts
status: done
created: 2026-12-17
---

# Budget alerts (W10.4)

## Purpose

The owner asked to be told when spending gets close to a budget, and when it
passes it, with sensible levels from the start. Only the app can read a budget;
the alerts, and the phone, belong to the server. This joins the two.

## Requirements

- Works without setup; the levels can be changed, switched off, or set for one
  category.
- Told once per category, month and level. It ends when money is added or a
  refund comes, and a new month starts over.
- No noise: tiny budgets, a planned monthly bill, no budget, refunds, several
  crossings in one bank refresh, and the first run on an existing budget.
- Plain words with the figures, in the inbox and on the phone. A tap opens the
  category on the Budget page. The figures never disagree with that page.

## Decisions

1. **Where is it worked out?**
   Decision: the app works out which budgets are close or over and sends that to
   the server (`POST /alerts/budget`), as L023 planned. The server decides what
   is new, keeps it, shows it and pushes it.
   Trade-off: **with the app closed on every device nothing is told** until it is
   next opened. Rejected: _the server opens the budget file and computes it_ (it
   would work with the app closed, but the server would need the budget engine,
   and could not read an end-to-end encrypted budget); _the app decides and
   pushes by itself_ (each device would tell its own copy, and phone keys would
   leave the server).
2. **Which levels?**
   Decision: close at 80%, over as soon as more than the budget is spent, the
   month as a whole on. 80% leaves a fifth to steer with.
   Trade-off: 80% at the end of a month is normal, so close counts only while
   the share spent is ahead of the share of the month gone.
3. **What is the limit?**
   Decision: spent plus left, as the Budget page has them, so what earlier
   months left counts. A category with no budget is never told.
4. **What is a planned bill?**
   Decision: every payment this month is from a schedule, or it is the only one
   and either uses the budget exactly or follows months with one payment each.
   Such a category is never close; over still is.
5. **Do scheduled payments count?**
   Decision: for the month as a whole, toward going over, as on the Budget page.
   Not yet for one category. The page began to place bills in categories
   (`getScheduleCategory`) while this was built; counting them is a later step.
6. **How does the phone stay quiet?**
   Decision: budget pushes wait for the next whole minute at least 30 seconds
   away, and two or more due together are one message. The first report of a
   budget fills the inbox already read and pushes nothing.

## Milestones

### 1. Close, over, settings, inbox and phone

- Change: everything above, in one change.
- Acceptance: on the demo budget, one crossing gives one push, several give one
  push, a refund ends the alert, and the same crossing again is not told twice.
- Verification: the tests named in [ALERTS.md](../docs/big-money/ALERTS.md#tests),
  and the app on demo data with a stand-in Bark server.

## Out of scope

- Working it out on the server with the app closed.
- Scheduled payments per category, and uncategorized spending.

## Risks

- The owner expects a push with the app closed. Settings says when it checks.

## Progress

- [x] Milestone 1

## Surprises

- Phone pushes are sent by background jobs, which run only with Plaid or backups
  on. With both off a push stays queued, for every kind of alert.
