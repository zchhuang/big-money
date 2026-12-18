---
slug: w3-correct-applied-categories
status: done
created: 2026-12-17
---

# Correct applied categories one at a time (W3)

## Purpose

The owner wants to "handle categorization attempts individually so i can
correct them". Categories applied unseen today can only be undone: those from
automatic categorizing after a sync (listed with Undo only), and from
Categorize and Categorize all (one Undo for the whole batch, on that visit).
Saved payee categories leave no record. When this is done, Review lists every
category applied unseen in the last 30 days, says why each one was applied, and
lets the owner change, undo or confirm each one, from the keyboard too.

## Requirements

- See why each one was made: AI (with the model), the owner's past choices, or
  one of their rules.
- Change one in one step, without undoing and choosing again.
- Check what Categorize and Categorize all applied (in Review and in Accounts).
- List transactions that saved categories (payee rules) filled in on arrival.
- A correction counts toward the payee's saved category as a choice does today
  (two agreeing choices, L043).
- One list in Review, keyboard like the queue's.

## Decisions

1. **Where the record lives**
   Decision: extend the synced run record of automatic categorizing
   (`auto-categorized:<run>` preferences, `server/categorization/automatic.ts`)
   with a kind (`automatic`, `categorize`, `saved`) and a reason for each item.
   Old records still read.
   Trade-off: one record for every device, at the cost of a slightly bigger
   preference value. The device-local journal was rejected because it does not
   sync.
2. **Change**
   Decision: take the applied category off, then approve the new one as an
   explicit choice (one review batch), so the saved-category rule applies.
   Trade-off: the queue's Undo for that change leaves the row uncategorized
   rather than restoring the applied category.
3. **Looks right**
   Decision: removes the item from the list on every device. It does not count
   as a choice.
4. **Saved categories**
   Decision: when sync's arrivals reach `categorization-arrivals`, any arrival
   whose category is the one the owner's rules set now is recorded as `saved`,
   whether or not automatic categorizing is on.

## Milestones

### 1. Server

- Change: run kinds and reasons; record for Categorize (unseen approve and
  apply-suggestions) and for saved arrivals; `categorization-automatic-confirm`
  and `categorization-automatic-change`.
- Verification: `yarn workspace @actual-app/core exec vitest --run src/server/categorization`

### 2. Review list

- Change: "Categorized for you" with the reason, Change, Undo and Looks right
  per row and per run, plus keys j/k, Enter/c, a and d.
- Verification: `yarn workspace @actual-app/web exec vitest --run src/components/review`,
  then exercised on a test server with demo data.
