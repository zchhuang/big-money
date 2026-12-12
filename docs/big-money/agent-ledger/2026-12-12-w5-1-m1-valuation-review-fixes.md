# 2026-12-12 — W5.1 M1 review fixes (`claude/w5-1-m1-valuation`)

- **Scope:** the coordinator's review of #86 at `2ae30f2b0`.
- **Changes:**
  - An account's or a currency total's unrealized gain is `null` when no
    holding's basis is known, with a new `knownBasis` count (partial when
    both counts are above 0).
  - `portfolio/selection.ts`: one rule for the current snapshot, used by
    `latestHoldings` and the value history, so the history ends on the
    overview's total across connections.
  - The broker total is the balance from the snapshot's own connection
    closest to its `asOf`; more than a day apart is `not-checked`
    (`broker-total-stale`, with `brokerAsOf`).
  - Negative prices: refused at the portfolio contract; the Plaid adapter
    leaves them out so the broker's value counts.
  - FINANCIAL_DATA and the `PortfolioValuePoint` type say history days are
    UTC dates.
- **Checks:** each fix's test failed first (bond-only account gave $0; the
  two-source history ended on B's value; a two-day-old broker total read as
  reconciled, a later total from another connection as unreconciled; a
  negative price was stored). Full results in the PR.
- **Remaining:** M3 labels "as of" times in local time.

**Second review (of `c343c5c05`):**

- `currentSnapshot(at)` counted a snapshot as read at every moment between
  `observedAt` and `confirmedAt`, so it disagreed with the history between
  reads. Reads are now discrete (the latest of `observedAt`, or
  `confirmedAt` once passed); ties go to the later first read, then the
  greater ID. `selection.test.ts` checks that for every day the rule gives
  the history's snapshot; it failed on the old rule.
- The broker total is checked only when read in the same batch as the
  holdings (own connection, batch version within the snapshot's); its
  institution `asOf` is shown, never compared, so a Friday close read on
  Monday is checked. A mutation treating every total as read with the
  holdings turned the new test red.
- New tests: a gift with a known $0 basis counts as gain (red when $0 was
  treated as unknown), a short's value is negative with an unknown gain, and
  a total from another connection is not used for the check.
- FINANCIAL_DATA: the selection rule, the tie, and when a re-read adds a
  history point.
