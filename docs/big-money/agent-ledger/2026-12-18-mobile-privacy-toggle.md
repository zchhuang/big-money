# 2026-12-18 — Privacy mode on the phone (claude/kind-keller-da31f6)

From the owner's request for an easy way to turn privacy mode on from the
phone. Not a roadmap workstream; it touches the phone layout and money display.

## Why

Privacy mode (the synced pref `isPrivacyEnabled`) could only be switched from
the desktop title bar's eye (⇧⌘P). Worse, `PrivacyFilter` turned itself off
below the narrow breakpoint unless a caller passed `isOnPhones`; only Portfolio,
Equity and the suggested budget did. With privacy on, Wealth, Budget, Accounts
and every transaction list showed their amounts on a phone.

## Changes

- `PrivacyFilter` and `FinancialInput` hide money at every width; the
  `isOnPhones` opt-in is gone.
- `MobilePageHeader` takes `privacyToggle`, which ends its right side with
  `mobile/MobilePrivacyButton`: an eye in the header's text color, struck
  through while privacy is on, with the title bar's labels. Set on Wealth,
  Budget (over time and table), Accounts, an account, Review, More, Portfolio
  and its subpages, Equity, and Owed to me. Edit pages and sheets leave it out.
- Chosen over a long-press on net worth: a long-press is invisible, exists on
  one page only, and has no way to show the state. The header already holds
  icon actions on the right on these pages, so the eye is one tap from each.
  No shake or two-finger gesture: neither shows the state, and shake is easy
  to trigger by accident.
- Leaks fixed: the phone's transaction amounts and running balances
  (`TransactionListItem`), the reconcile banner, the budget table's
  uncategorized and overspent banners, Owed to me (totals, rows, and a row's
  detail when it names an amount), the Review rows, and an alert's status and
  hint when they hold a figure. Owed to me and Review leaked on desktop too.
- `PrivateFigure`: a figure inside a `<Trans>` sentence that privacy hides
  while the words stay readable.
- DESIGN.md (Navigation: "Privacy on a phone") and a release note.

## Checks

- An audit e2e (not committed) turned privacy on at 375px and listed text
  with a figure that was neither faded nor in Redacted Script, on Wealth (all
  three views), Budget, the budget table, Review, Accounts, an account, Owed,
  Alerts, Expected payments, Equity and Reports. With privacy off it found
  10–54 figures per page that has data; with it on, it found the overspent
  banner and an account's amounts before the fixes, and nothing after.
- `MobilePrivacyButton.test.tsx` fails with the old `PrivacyFilter`.
- `e2e/privacy.mobile.test.ts`: on Wealth, the budget table and an account.
- typecheck, lint, the web unit suite; VRT for the phone tests in Docker.
- The demo has no Review, Owed or alert items, so those fixes were checked by
  reading the code and the existing unit suites, not on screen. Portfolio was not
  re-audited; its figures already used `Private`.

## Handoff

- A parallel session is moving Review into Accounts and changing the tab bar.
  If it lands, keep `privacyToggle` on whichever header replaces Review.
- Undo toasts after a budget move still name the amount just moved.
