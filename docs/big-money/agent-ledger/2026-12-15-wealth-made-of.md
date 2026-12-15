# 2026-12-15 — What net worth is made of (wealth-made-of, W9.1)

- **Task:** build the owner's second view of Wealth, the stacked chart, as a tab
  of its own. Branch `claude/wealth-made-of`.
- **Changes:**
  - `/wealth/made-of`, beside the balance sheet. `composition.ts` is pure and
    reads the same accounts as home; nothing new is fetched or stored.
  - `components/charts/StackedMonthsChart.tsx` is shared: the budget page is to
    use it next. It draws a gap between segments; pair it with a table.
  - Six tokens, `theme.chartSeries1` to `6`, in both modes. DESIGN.md has the
    values and the rule that a series color never works alone.
  - `StatStrip` takes a series color, marks net worth in Bullion, and can give
    each cell one row on a phone or tablet.
- **Checks:** see the PR's Testing section.
- **Gotcha:** after merging a migration, clear `node_modules/.vitest-cache`
  before the server tests (the `troubleshooting-actual-dev` skill says why).
