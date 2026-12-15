# 2026-12-15 — What moved net worth (claude/wealth-what-moved, W9.1)

- **Task:** the owner's third view of Wealth, as a tab: prototype C's waterfall.
- **Changes:**
  - `/wealth/moved`. `movement.ts` (a month, class by class) and `waterfall.ts`
    (where the bars sit) are pure and read the same accounts as home.
  - Start + changes + accounts added = end, exactly. A test holds that, and the
    e2e test checks that one month starts where the last one ended.
  - `MonthStepper.tsx` moved out of the budget header, and `ChangeList.tsx` out
    of Recent changes, so both views of each share them.
- **Limit:** a connected loan with no transactions has no known past. Its change
  reads "unknown", and its latest balance stands at both ends, as on home. The
  server's daily balances (#114) are not read here yet.
- **Checks:** see the PR's Testing section.
- **Gotcha:** when nothing changed, `yarn typecheck` restores
  `packages/desktop-client/build` from lage's cache, which can be an older
  build. Build the web app after it, or an e2e run on the build tests old code.
