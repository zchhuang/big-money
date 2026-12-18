---
slug: property-value
status: in-progress
created: 2026-12-18
---

# Property you own, at a value you estimate

## Purpose

The owner wants their home, a rental or land in net worth at an estimated
value they update by hand. An off-budget account kept by hand (the demo's
"House Asset") already counts on Wealth, under Other, but nothing names it as
property and updating its value means working out a transaction by hand.

## Requirements

- "Add a section for rental property with estimated value", "for property
  ownership" (owner, 2026-12-18).
- Chosen by the owner on 2026-12-18: the small upgrade (no server source, no
  property page), a Property group of its own on Wealth, an optional purchase
  price and date, rent income and expenses left for later.

## Decisions

1. **How it is built**
   Decision: a `property` Wealth class for accounts kept by hand, and an
   Update value dialog that writes one adjustment for the difference.
   Trade-off: no Portfolio entry and no mortgage link; rejected a sealed
   server source like equity (L061) and a property record with its own page.
2. **Which accounts are property**
   Decision: the person's choice from the "by hand" label, else an off-budget
   account that started with money and whose name says house, home, condo,
   apartment, townhouse, property, real estate, land or rental.
3. **Purchase price and date**
   Decision: a synced preference per account (`property-purchase-<id>`),
   like the class choice; the dialog shows the gain since then.
4. **Color**
   Decision: Teal (`chartSeries3`, unused until now).

## Milestones

### 1. Class

- Change: `wealthModel.ts`, `composition.ts`, labels, colors, Ask.
- Verification: `yarn workspace @actual-app/core run test wealth`.

### 2. Update value

- Change: a dialog from the balance sheet and Needs attention.
- Verification: unit test of the adjustment, then on a test server with demo
  data.

### 3. Docs

- DESIGN.md, ARCHITECTURE_LEDGER.md, agent ledger, release note, screenshots.

## Out of scope

- Rent income and expenses, a linked mortgage, Portfolio.
