---
slug: w2-3-history
status: approved
created: 2026-12-12
---

# W2.3 slice 1: a preview before history is written

## Purpose

Mapping a bank account to a budget account writes its history at once: every
row from the start date, with no chance to see what is coming. A budget that
already has some of those transactions, from Actual's own bank sync, a file
import or typing them in, can end up with each one twice. When this slice is
done, the user sees what a mapping will write before anything is written:
the rows and totals by month, the opening balance, and the rows the budget
already has. Each of those is adopted rather than written again, so linking
real sources cannot duplicate history.

## Requirements

- ROADMAP W2.3: "import/backfill previews … deduplication … and discrepancy
  review", and W2's gate: sources "imported and replayed without duplicated
  spending".
- Coordinator (2026-12-12), approving the W2.3 proposal: slice 1 first, the
  four decisions below with the recommendations as defaults, and slices 2
  (the held list) and 3 (the W2 gate replay test) after it or beside it.
- Standing rules: never change an amount the bank reported; nothing is
  written without the user when it is uncertain; invented fixtures and Plaid
  Sandbox only.

## What exists today

Checked in the code on 2026-12-12:

- **Mapping:** `financial-account-map` and `financial-account-map-new`
  (`loot-core/src/server/financial/app.ts`) call
  `POST /financial/accounts/:id/map` with `{actualAccountId,
  importStartDate}`. The next sync writes every live row from the start date
  (`applyLedgerPlan`, `financial-sync/coordinator.ts`).
- **Start date:** a new mapping starts 90 days back
  (`BankAccountMappingRow`, `DEFAULT_START_DAYS`). A later start date only
  keeps new rows out. An earlier one writes the older rows at the next sync
  (FINANCIAL_DATA, Actual Ledger Projection).
- **How rows land:** `addRows` uses Actual's `reconcileTransactions` with its
  strict ID check. A hand-entered row with no import ID and the same amount
  within Actual's window is merged into at most one new row. A row that
  already carries an import ID, from Actual's own bank sync or a file import,
  is never matched, so it is duplicated (FINANCIAL_DATA, known limits).
- **A preview mode exists:** `reconcileTransactions` takes `isPreview`, which
  reports what it would add and which rows it would match, and writes
  nothing.
- **Load history** fills investment activity only (PLAID.md). It writes no
  budget rows, so this slice leaves it alone. Cash history arrives with the
  link, and the start date decides what is written.

## Decisions

Approved by the coordinator on 2026-12-12, the recommendation in each case;
the user may revisit.

1. **What happens to a transaction the budget already has**
   Decision: adopt it. The budget row gets the bank transaction's import ID
   and keeps its own category, payee, notes and splits. From then on the
   sync follows the bank on that row. The alternatives stay one click away:
   "Start after them" moves the start date past the last such row, and
   "Import anyway" writes the bank's rows beside them.
   Trade-off: amount and date alone can pair two different purchases of the
   same size. So only a unique pair is adopted by default. A row with more
   than one candidate waits for the user's choice, and every pair is listed,
   so a wrong one can be unticked.
2. **When the preview is shown**
   Decision: it is required on a first mapping, and on moving a mapping to
   another budget account. It is also shown before an earlier start date is
   saved, since that writes older rows. A later start date writes nothing,
   so it needs no preview.
   Trade-off: one more step on every new mapping. Rejected: an optional
   preview, which the user would skip exactly when it matters.
   Changed 2026-12-17 (L055): adding an account by itself, or by "Add to budget", makes a
   new, empty budget account without the preview, as nothing can overlap there.
3. **Where the held list lives** (slice 2)
   Decision: in Review, as a section beside Transfers and Refunds.
   Trade-off: held rows are not shown on the account page. The balance
   check there can link to the section.
4. **The cutoff when a source is replaced** (slice 4)
   Decision: proposed as the first day both sources report, and editable.
   Trade-off: a proposed day can be wrong when one source skips days. The
   preview shows the rows on either side before anything is written.

## Design

- **Server: a plan for a mapping that is not saved yet.**
  - `POST /financial/accounts/:id/preview` takes `{actualAccountId,
    importStartDate}`. It returns the planned rows and the opening row the
    sync would write for this account under that mapping, from the same pure
    projection as the real plan (`financial/projection.ts`).
  - It stores nothing, and it is scoped like `/map`: the profile, the active
    budget, and an account of this profile.
  - The response carries a `revision`, a hash of those rows. The map
    request may send it, and it is refused (`financial-preview-changed`)
    when a source ingest changed the rows since the preview.
- **Budget: what would happen.**
  - `financial-account-preview` gets that plan.
  - Its summary covers rows and in/out totals by month, the opening
    balance, pending rows, and rows held (reconciled, or in a closed
    account). It runs `decideSync` and `reconcileTransactions` with
    `isPreview` on the target account, and writes nothing.
  - **Overlaps:** for each planned row it lists the live budget rows in the
    target account with no Big Money import ID (none, or another source's),
    the same amount, and a date within Actual's match window. Each is marked
    one of three ways:
    - `merges`: Actual would merge it anyway;
    - `adopt`: unique, adopted by default;
    - `choose`: more than one candidate on either side.
  - The summary also says when the target account is linked to Actual's own
    bank sync, which would go on adding copies.
- **Budget: adopting.**
  - `financial-account-map` takes `adopt: {importedId, rowId}[]` and the
    preview's `revision`. The server mapping is made first.
  - In one mutation, each adopted row then gets the import ID, after a
    check that it is still live, in that account, of that amount, and has
    no Big Money ID. The next sync finds it by import ID and updates it.
  - If those writes fail, the mapping is undone, as `map-new` already does
    when creating the account fails.
- **Screen.**
  - In the mapping row (`BankAccountMappingRow`), choosing a budget account
    and a date opens the preview: totals by month, the opening, and the
    overlap list with a checkbox per pair.
  - Its buttons are Map (or "Import from <date>"), "Start after them" and
    "Import anyway", and Cancel. Map stays disabled while a `choose` pair is
    undecided.
  - Night Shift tokens only; no new colors.

## Milestones

### 1. Server preview

- Change: `/financial/accounts/:id/preview` and its service call, with the
  `revision`. `/map` checks a revision when one is sent.
- Acceptance:
  - the preview's rows equal what the real plan holds after the same
    mapping;
  - nothing is stored;
  - another profile's account and an inactive budget are refused;
  - a changed source makes the map's revision check fail.
- Verification: `yarn workspace @actual-app/sync-server exec vitest run
  src/financial` with fail-first tests.

### 2. Budget preview and adoption

- Change: the `financial-account-preview` handler, the overlap
  classification, and `adopt` on the map handlers.
- Acceptance, on a real test budget:
  - a hand-entered row is `merges`;
  - a file-imported row is `adopt`, adopted, and then updated by the sync,
    with no second row;
  - two same-amount rows are `choose`;
  - a row changed between preview and map is not adopted;
  - a failed adoption undoes the mapping;
  - the preview writes nothing.
- Conditions (coordinator, 2026-12-12), each with a fail-first test:
  - An adopted row keeps the user's payee, category, notes, cleared state
    and splits. The first sync after adoption does only what the bank-row
    rules already allow (D1): it updates amount and date until the row is
    reconciled, and never touches a reconciled row.
  - A split or reconciled overlap row is listed as `choose` or `held`,
    never adopted by default.
- Verification: `yarn workspace @actual-app/core exec vitest run
  src/server/financial src/server/financial-sync`, fail-first.

### 3. The preview on screen

- Change: the preview step in the mapping row, on desktop and phone, with
  tests in `BankConnections.test.tsx` and a release note.
- Acceptance: a first mapping cannot be saved without the preview; choices
  are sent as `adopt`; "Start after them" moves the date and previews again;
  an earlier start date shows the preview; a later one does not.
- Verification: `yarn workspace @actual-app/web exec vitest run
  src/components/banksync`, plus before and after screenshots at 1280 and
  375 on fixture data.

### 4. Acceptance on Plaid Sandbox

- Change: none expected; ROADMAP evidence.
- Acceptance:
  - a budget account already holds a file import and a hand-entered row
    that overlap a Sandbox Item's history;
  - the preview lists them, and mapping with the defaults writes no
    duplicate;
  - the budget's totals equal the bank's.
- Verification: the run and its screenshots.

## Out of scope

- The held list (slice 2), the W2 gate replay test (slice 3), source
  replacement (slice 4), reprocessing and balance history (slice 5).
- Unlinking Actual's own bank sync from an account: the preview warns, and
  the user does it in Actual's account menu.
- Matching rows across two budget accounts, or two sources' reports of one
  payment (a W2.2 item).
- Investment activity and Load history.

## Risks

- **A wrong adoption.** Amount and date can pair the wrong purchase. Only
  unique pairs default to adopt, every pair is listed, and an adopted row
  keeps the user's category. The test with two same-amount rows checks
  that nothing is adopted without a choice.
- **A stale preview.** A sync between preview and map can change the rows.
  The revision check refuses the map, and the screen previews again.
- **Actual's own bank sync keeps adding copies** after the mapping. The
  preview says so, and the acceptance run checks the warning.
- **Real overlap rates and date drift are unknown** until the user maps real
  accounts over an existing budget. The match window is Actual's own, and
  the acceptance run uses Sandbox and invented rows only.

## Progress

- [x] Decisions approved (2026-12-12, all four as recommended, by the coordinator; the user may revisit)
- [x] Milestone 1 (2026-12-12): `/preview`, its rollback-based service call and revision, the map's revision check, and loot-core's thin `financial-account-preview` handler (the sync-server guide wants each route shipped with its caller)
- [x] Milestone 2 (2026-12-12): `financial-sync/history-preview.ts` (summary by month, overlap kinds `merges`/`adopt`/`choose`/`held`, `adoptRows`), the preview handler's summary and overlaps and bank-sync flag, and `previewRevision` and `adopt` on the map handlers, with the mapping undone if adoption fails
- [x] Milestone 3 (2026-12-12): the preview panel in the mapping row (`MappingPreviewPanel`, `MappingPreviewOverlap`, `mappingPreviewModel`), required for a first mapping, a move, a new account and an earlier start date; the M2 second-review follow-ups (the mapping read before an adoption, a lost map answer checked, every held reason, `split` on overlap rows). From the review of M2 (coordinator, 2026-12-12), the screen had to:
  - tell the user to turn off Actual's bank sync for the account first, when its overlaps are held as `actual-bank-sync`;
  - explain `financial-adoption-changed` (a chosen row changed: nothing was adopted and the mapping was put back), `financial-adoption-failed`, and `financial-adoption-not-undone` (the account stays mapped with nothing adopted), and `financial-sync-in-progress`.
- [x] Milestone 4 (2026-12-12): Sandbox run on a throwaway server (one Item with
      checking, savings, card and a fourth account; invented budget rows). It found two
      preview errors, fixed here with tests: the Starting Balance shown when rows of the
      user's own stay (the sync writes none then), and a move counting rows that stay
      in the old account. Rerun on the fixed build: every preview's "after import"
      balance equals the account after the import and sync, and every re-sync changes
      nothing. Evidence in `docs/pr-evidence/w2-3-acceptance/` and the ROADMAP.

## Surprises

- The projection needs the budget currency, so `/preview` takes
  `budgetCurrency`, and a map that sends `previewRevision` sends it too.
- A fourth kind, `held`, is needed: a row that fits but is reconciled or
  split. Rows of another source that are reconciled or split are never
  adoptable, and `adoptRows` refuses them even if asked. A planned row that
  Actual's import would merge into a reconciled row is `held` too, because
  that import skips it and the bank's row does not reach the budget.
- M4: the acceptance "the budget's totals equal the bank's" holds only when
  nothing of the user's own stays in the account: then the opening is
  written and the account equals the bank. With rows of their own left (an
  unchosen candidate, a reconciled row, a transfer they entered), the
  account keeps its own starting balance, and the preview now shows the
  difference instead of promising an opening.
- M4 review: the sync read own history before the import merged a
  hand-entered row, so the opening came one sync later, and the balance
  check in between offered an adjustment of its amount that would then
  have kept it out. The sync now reads own history after pass 1, so the
  opening lands in the same run (a test runs the sync once).
- M4 review: the sync copies the bank's pending flag onto kept, merged and
  linked rows, so the preview moves each to the side it ends on.
- M4: a move leaves rows already in the budget in the old account (as
  designed since 2026-12-09); the preview had counted them as imported.
- M3: "Import anyway" is not a button of its own. Unticking a pair, or
  "None of these" on a choice, adds the bank's transaction beside the
  person's row, which is what it would have done.
- M3: map-new on a move had the same gap the second M2 review found in the
  map handler: its move back after a failed account creation used a start
  date it might not have read, which would have meant all history. It now
  reads the mapping first too.
- Review of M2 (coordinator, 2026-12-12):
  - Actual's own bank sync re-reads 90 days on each run, so an adopted row
    either gets a copy from it or loses its import ID to it. Overlaps in
    such an account are `held` (`actual-bank-sync`), and `adoptRows`
    refuses the account.
  - A sync between the map and the adoption would add the bank's rows the
    user had chosen to keep. Adoption holds the sync lock, and is all or
    none: a pair that no longer fits undoes the map.
  - A failed undo is reported (`financial-adoption-not-undone`).
  - Transfer rows are `held` (`transfer`), never adopted.
  - `adoptRows` checks the ID against this account's plan after the map,
    and the date window. Overlaps use only the rows the sync would add.
- A split entered by hand, with no import ID, is still `merges`. Actual's
  import merges into it today (W2.2), and the sync then holds the bank's
  amount changes as `split`. The preview reports what will happen. The
  coordinator decided (2026-12-12) to keep it: the alternative adds a
  duplicate. M3 shows it as "Will merge into your split".
- Review of M1 (coordinator, 2026-12-12):
  - A mapping brings more than rows and an opening: removals still to
    apply, transfers, and wallet rows. The preview and its revision cover
    all three.
  - The app used to move a mapping as unmap, then map. A refused map then
    left the account unmapped. A move is now one atomic `/map` with
    `moveFrom`.
