---
slug: w2-3-replace
status: approved
created: 2026-12-12
---

# W2.3 slice 4: replacing a source

## Purpose

The owner's first real link will most likely land on an account that already
has history. That account follows Actual's own bank sync, or holds file
imports, with hand-entered and reconciled rows among them, and is moved onto a
Plaid link. Later, the same bank may be linked again as a new Plaid Item, with
new Item, account and transaction IDs for the same bank account.

Today each of these duplicates history or stops at "unlink first". When this
slice is done, the user can replace an account's source from the mapping
screen:

- The preview shows, before anything is written, what is kept, what is taken
  over by the new source, and what is added.
- Nothing is duplicated and no edit is lost.
- Reconciled rows are never changed.
- The Starting Balance stays right.
- The replacement can be undone until the new source first writes to the
  account.

## Requirements

- ROADMAP W2.3: "source replacement, deduplication". W2's gate: sources
  "imported and replayed without duplicated spending".
- Coordinator (2026-12-12), approving slice 4:
  - cover the owner's likely first real link (Actual's own bank sync and/or
    file imports, with hand-entered and reconciled rows, moved onto Plaid);
  - cover a re-linked Plaid Item;
  - no duplicates, no lost edits, reconciled rows stay held, the Starting
    Balance stays right;
  - an undo path, or at least a preview before anything is written, reusing
    slice 1's preview.
- Slice 1 decision 4 (`plans/w2-3-history.md`): the cutoff is proposed as
  the first day both sources report, and is editable.
- Standing rules: never change an amount the bank reported; nothing is written
  without the user when it is uncertain; invented fixtures and Plaid Sandbox
  only.

## What exists today

Checked in the code on 2026-12-12:

- **The mapping preview** (`financial-sync/history-preview.ts`, slice 1) sorts
  each planned row that meets a budget row into `merges`, `adopt`, `choose` or
  `held`. Adopting gives the budget row the bank's import ID and keeps
  everything else (`adoptRows`).
  - Only rows with no Big Money import ID are candidates (`NOT LIKE
    'big-money:%'`).
  - Reconciled, split and transfer rows are `held`, never adopted. With
    "Import anyway", the bank's row is written beside them.
- **Actual's own bank sync.** When the target account has `account_id` or
  `account_sync_source` (`isOnActualBankSync`), every overlap is `held` with
  `actual-bank-sync`, and the user is told to unlink it first. Actual's
  `account-unlink` clears the link fields. For GoCardless it also deletes the
  provider's requisition when no other account uses it, and that cannot be
  undone.
- **A re-linked Item.** Identity is scoped by provider, connection and
  external ID (FINANCIAL_DATA, Identity), so a new Item is a new financial
  account with new canonical transactions. Disconnecting the old Item deletes
  only its Plaid records (`plaid/store.ts` `remove`). Its financial account,
  its mapping and its transactions stay in the financial store.
  Mapping the new account onto the same budget account therefore:
  - finds no overlaps, since the old rows carry Big Money IDs;
  - adds every row again;
  - writes a second Starting Balance, because the old opening is a Big Money
    row and does not count as the user's own.
- **Starting Balance.** An account holding any row with no Big Money import ID
  has its own starting balance, and the bank's opening is held `own-history`
  (`readOwnHistory`). An account moved off Actual's sync keeps Actual's own
  opening row on that rule.
- **Mapping constraints.** Each budget row belongs to at most one canonical
  transaction. Unmapping drops this budget's links for the account, except the
  links of removals not yet applied (FINANCIAL_DATA, Unmapping).

## Decisions

Approved by the coordinator on 2026-12-12, D1–D5 and M1–M4 as proposed,
with the conditions below each decision; the user may revisit any of them.

1. **One replace flow for every old source.**
   Recommendation: when the target budget account is on Actual's own sync, or
   already holds the rows of another mapped bank account, mapping into it is a
   replacement. The old source is Actual's sync, or that Big Money account.
   File-imported and hand-entered rows are handled as slice 1 handles them, in
   the same preview.
   Trade-off: one more mode in the preview. Rejected: a separate "Replace
   source" screen, which would repeat the preview.
2. **Reconciled and split rows in a replacement.**
   Recommendation: adopt a reconciled or split row by default when it is the
   only candidate for a bank row of the same amount, within Actual's match
   window. Adopting sets only the import ID. Afterwards the sync holds the row
   where it is (`locked`, or `split` on an amount change), and the held list
   shows it whenever the bank's version differs. Transfer rows stay `choose`.
   Trade-off: this relaxes slice 1's condition, "never adopted by default",
   for replacements only. Without it, every reconciled month of the old source
   gets a second copy. Rejected: holding them as in slice 1, which duplicates
   exactly the rows the owner checked most carefully.
   Condition (coordinator): each such row is its own line in the preview,
   "Will link to the bank's row, stays reconciled" (or "stays split"), with
   any difference from the bank's row, and can be unticked to keep it out.
   The relaxation is recorded here and in FINANCIAL_DATA.
3. **The cutoff.**
   Recommendation: as slice 1 decided, the first day both sources report,
   editable. Rows dated before it stay exactly as they are and still count as
   the account's own. From the cutoff on, overlaps are adopted. Old-source
   rows the new source does not report are listed as "kept here, not reported
   by the bank" and never deleted. New rows are added.
   Trade-off: a kept row after the cutoff may be a pending row the old source
   never cleared. The user deletes it by hand, from the list. Rejected:
   deleting them, which writes without the user when it is uncertain.
   Condition (coordinator): before anything is written, the preview shows
   the cutoff, the old rows after it that the bank does not report, and the
   single Starting Balance figure the account ends with. A test shows a
   replacement never ends with two Starting Balances, the re-linked Item
   included.
4. **What happens to the old source.**
   - **Actual's sync:** the replacement clears the account's link fields
     itself, as `account-unlink` does. It never deletes the provider's
     requisition, so undo can put the link back.
   - **An old Big Money account:** it is unmapped from this budget in the same
     server request that maps the new one (`/map` with `replaces`). Its
     Starting Balance row is adopted as the new account's opening, so there is
     one opening, and it follows the bank until reconciled.

   Trade-off: Actual's sync stays set up at the provider until the user
   removes it there. Rejected: calling `account-unlink`, which cannot be
   undone for GoCardless.
   Condition (coordinator): the provider's delete is never called. The
   screen and the docs say the old link (a GoCardless requisition, or a
   SimpleFIN connection) stays active at the provider, and how the owner
   revokes it there.

5. **Undo.**
   Recommendation: the replacement keeps a record in the budget, a synced
   preference per account. It holds:
   - each adopted row's previous import ID;
   - the cleared link fields;
   - the replaced Big Money account and its start date.

   "Undo replacement" restores them and unmaps the new account. It is offered
   until the first sync writes to the account after the replacement; the
   preview and the held list protect from then on.
   Trade-off: no undo after rows have been added. Rejected: undo at any time,
   which would have to delete rows the new source added, and could lose edits
   made to them since.
   Condition (coordinator): undo restores exactly the import IDs, the link
   fields, the old mapping and the opening, tested byte for byte on the
   budget rows. The screen says plainly when undo stops being available.

6. **A guard until replacement exists** (coordinator's condition, M1).
   Today a re-linked Item mapped plainly duplicates every row and adds a
   second Starting Balance. From M1, mapping a bank account that looks like
   one already mapped in this budget (same institution, mask and type, in
   another connection) is refused as a plain mapping and points to
   replacing it.

## Design

- **Server.**
  - `/financial/accounts/:id/preview` and `/map` take `replaces`, the old
    financial account mapped to the same budget account in this budget.
  - The preview plans as if the old mapping were gone.
  - `/map` unmaps the old account and maps the new one in one transaction.
    It is refused when the old account is not mapped there
    (`financial-replace-mismatch`), or when a revision changed.
  - An undo request is `/map` back to the old account with the new one as
    `replaces`.
- **Budget preview, replacement mode** (`history-preview.ts`):
  - Candidates also include rows whose import ID is the old source's: Actual's
    sync IDs, or the replaced account's `big-money:` IDs.
  - The replaced account's opening row is matched to the new opening.
  - Under decision 2, reconciled and split rows can be `adopt`.
  - The response adds:
    - `replaces` (Actual's sync, or the old account's name);
    - the proposed cutoff;
    - the rows kept after the cutoff;
    - the Starting Balance before and after;
    - the balance after import against the bank, as slice 1 already shows.
- **Budget write** (`financial-account-map`, replacement), in one mutation:
  - check each adopted row is unchanged since the preview, as slice 1 does;
  - write the undo record;
  - clear Actual's link fields;
  - adopt the rows.

  If the server map fails, nothing is written. If the budget write fails, the
  server mapping is undone, as `map-new` does.

- **Undo** (`financial-account-replace-undo`): refused once the account has a
  row written by the new mapping. Otherwise it restores the import IDs and the
  link fields, then sends the server's undo `/map`.
- **Screen** (`BankAccountMappingRow`, slice 1's preview panel):
  - "Replaces Actual's bank sync" or "Replaces <old bank account>";
  - the cutoff, editable;
  - the counts kept / taken over / added, and the Starting Balance line;
  - Map is labelled "Replace";
  - after replacing, an "Undo replacement" button on the row while undo is
    possible;
  - Night Shift tokens only.

## Milestones

### 1. Server: replacing a mapping

- Change: `replaces` on `/preview` and `/map`, atomic, with the mismatch
  refusal; the re-link guard (decision 6).
- Acceptance:
  - the old mapping's links are gone and the new ones exist, in one
    transaction;
  - another profile's account, another budget's mapping, or an old account
    not mapped there is refused, and nothing changes;
  - the undo map restores the old mapping;
  - a plain map of an account that looks like a mapped one (same
    institution, mask and type, another connection) is refused, and with
    `replaces` it goes through.
- Verification: `yarn workspace @actual-app/sync-server exec vitest run
  src/financial`, fail-first.

### 2. Budget: preview, write and undo

- Change: replacement mode in `history-preview.ts`; the replacement write and
  undo record; the undo handler.
- Acceptance, on a real test budget:
  - **An account on Actual's sync**, with Actual-synced, file-imported,
    hand-entered, reconciled and split rows and Actual's own opening:
    - no duplicates;
    - categories, payees, notes and splits kept;
    - reconciled rows keep amount and date, and are listed held when the bank
      differs;
    - the own Starting Balance unchanged;
    - the link fields cleared, the provider never called.
  - **A re-linked Item**: the old account's rows taken over, one Starting
    Balance, and the next sync changes nothing.
  - **Rows after the cutoff the bank does not report** are kept.
  - **Undo** restores import IDs, link fields and the old mapping, and is
    refused after the first write.
  - **A failure** at either step leaves nothing half done.
- Verification: `yarn workspace @actual-app/core exec vitest run
  src/server/financial src/server/financial-sync`, fail-first.

### 3. On screen

- Change: replacement in the preview panel, and Undo replacement, on desktop
  and phone; a release note.
- Acceptance: a replacement cannot be saved without the preview; the cutoff
  re-previews; Undo appears only while possible.
- Verification: `yarn workspace @actual-app/web exec vitest run
  src/components/banksync`; before and after screenshots at 1280 and 375,
  Normal and Late, on fixture data.

### 4. Acceptance on Plaid Sandbox

- **Actual's sync:** a budget account carries a stub Actual sync link, as in
  slice 1's run, with invented rows: synced, file, hand-entered, reconciled
  and split. It is replaced by a Sandbox account whose history covers them.
- **A re-link:** a second Sandbox Item for the same custom user replaces the
  first.
- Both: no duplicates, edits kept, reconciled rows held, the Starting Balance
  right, totals equal to the bank, and a second sync changes nothing. Undo is
  shown once and works.
- Verification: the run, its screenshots, and ROADMAP evidence.

## Out of scope

- Merging two canonical accounts in the financial store (one physical account
  seen through two Items). The budget side carries the history over; the store
  keeps both.
- Two sources reporting one account at the same time (a W2.2 cross-source
  item).
- Removing the provider link at GoCardless or SimpleFIN: the user does it
  there.
- Reprocessing and balance history (slice 5).

## Risks

- **A wrong pair is taken over.** Only unique pairs are taken by default.
  Every pair is listed and can be unticked, and undo is available until the
  first sync.
- **Undo after another device synced the replacement.** The undo record is a
  synced preference, so every device sees it. Undo checks for rows written by
  the new mapping in any account before it runs.
- **Plaid's history is shorter than the old source's.** The cutoff then falls
  inside the old history, and everything before it stays as it is.

## Progress

- [x] Decisions approved (coordinator, 2026-12-12, with conditions)
- [x] M1 server replace, and the re-link guard (2026-12-12; Sandbox: a
      second Item for the same bank account was refused and its note shown)
  - Review fixes (coordinator, #93): "This is a different account"
    (`confirmDistinct`, recorded), siblings of one connection never count as
    one, no profile-wide unseals, preview refuses a move with `replaces`, and
    the server restores the old start date on undo.
- [ ] M2 budget preview, write and undo
  - Server first (coordinator, before M2): `confirmDistinct` names the
    lookalike and every lookalike is recorded; an account a connection
    stopped reporting can be replaced within that connection, and the guard
    flags it; the undo record ends at the first sync write or an unmap
    (409 `financial-undo-expired`).
  - M2a, server side of an adopting replacement (2026-12-12, approved by
    the coordinator): `/map` with `replaces` takes `adopt` (pairs of a new
    canonical transaction and an old budget row) and `adoptOpening`, and
    records them in the same transaction as the replacement, so adoption
    neither ends the undo nor can be left half done. The replacement record
    keeps the old account's mapping exactly as stored (opening and every row
    link, removal flags included); the undo restores it.
  - M2b, the budget side for a re-linked Item (2026-12-12):
    - `/preview` with `replaces` returns the old account's pairs and opening
      row (`replaced`), since the budget cannot tell which `big-money:` rows
      are whose.
    - `financial-sync/replacement.ts` sorts, writes and undoes.
    - The preview, map and undo handlers use it.
    - Tested on a real test budget: rows taken over with every edit kept, a
      reconciled row kept reconciled, rows after the first reported day
      kept, the next sync adding nothing (by row ID, and by import ID
      alone), an exact undo, and the refusal, changed-row and lost-answer
      paths.
  - Above 20,000 row links the undo keeps only the start date (coordinator,
    re-review of #108); the preview says so, and M3 shows "Undo will
    restore the start date only for an account this large".
  - The budget's undo record stays on the device that made the replacement
    (review of #111, ARCHITECTURE_LEDGER L027). M3 says Undo is on this
    device only. Above 20,000 taken-over rows there is no undo, and M3
    shows "This account is too large to undo".
  - Not in M2b: replacing Actual's own bank sync (its link fields and rows,
    the first acceptance bullet). It needs the cutoff and the
    provider-never-called check, so it lands apart.
- [ ] M3 on screen
- [ ] M4 Sandbox acceptance

## Surprises

- The Plaid adapter had no way to recognise a bank account across Items, so
  M1 added a fingerprint (institution, type, subtype, mask), sealed with the
  account. Accounts stored before it get it on their next refresh; in the
  Sandbox run the server's start-up refresh filled it in before the screen
  was opened.
- The guard only sees an old link that is still mapped. An owner who unmaps
  the old link first and then maps the new one still gets the duplicates;
  M2's replacement is the fix. Disconnecting an Item keeps its mapping, so
  the usual re-link is covered.
- `replaces` has no caller in the app until M2. It is a field on the existing
  `/map` and `/preview` routes, not a new route.
- Without a way through, M1 would have left an owner who re-links with no
  choice but unmap-then-map, which brings the duplicates back. The
  coordinator added "This is a different account" to M1, recorded on the
  account so it is not asked again, and the note tells the owner to keep the
  old link until replacing lands.
