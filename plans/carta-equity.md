---
slug: carta-equity
status: approved
created: 2026-12-17
---

# Private-company equity entered by hand (Carta)

## Purpose

Carta has no Plaid connection, so the owner's stock plan at a private company
is missing from net worth. The owner enters each grant and an estimated price
per share; the vested value appears on Wealth and Portfolio like a brokerage
account, and the grant document can be kept beside the grant, encrypted.

## Requirements

- "Manually add my stock plan and an estimated value."
- "Upload the grant here, as long as it's stored securely."
- Grant kinds: stock options (strike), RSUs, shares owned (owner, 2026-12-17).
- Counts: vested shares only, options net of strike, an option under water
  counts as $0; unvested is shown beside the total, not in it (owner).
- The document is kept only: never read by AI, never leaves the server (owner).
- The estimate is the owner's; the app never values the equity for them.

## Decisions

1. **How it is built**
   Decision: approach A (owner): a `manual-equity` source in the financial
   module. Each company is a connection; its grants become one investment
   account with one security per grant, ingested through `ingestBatch` like
   Plaid. Portfolio, valuation, monthly tracking rows and Wealth then work as
   for a broker.
   Trade-off: vesting has to be re-read daily (a job) instead of worked out on
   read; rejected an own read model (B, more screen code) and a hand-kept
   account (C, no vesting).
2. **Storage**
   Decision: new tables in `account.sqlite`, owned by the profile, every
   payload sealed with the vault key (AAD names profile, table and row), so
   they are in encrypted backups and never in the budget file. Documents:
   PDF, PNG or JPEG, at most 10 MB, type checked by magic bytes, never logged.
3. **Value of a grant**
   Decision: security price = estimate − strike, floored at 0 (strike 0 for
   RSUs and shares); quantity = shares vested on the read's day; cost unknown.
4. **Version**
   Decision: `revision × 1 000 000 + UTC epoch day`, so an edit or a new day
   is a new batch and a re-read the same day changes nothing.

## Milestones

### 1. Server

- Change: `financial/equity/` (models, vesting, repository, service, source,
  router), migration, daily job, routes under `/financial/equity`.
- Acceptance: a grant entered over HTTP shows as a holding in
  `/financial/portfolio/overview` with the vested, net-of-strike value.
- Verification: `yarn workspace @actual-app/sync-server run test equity`.

### 2. App

- Change: an Equity page (companies, estimate, grants, document) reached from
  Portfolio; the account joins the budget off-budget like other investments.
- Acceptance: on a test server with demo data, Wealth and Portfolio show it.
- Verification: unit tests, then the page exercised on port 5007+.

### 3. Docs

- FINANCIAL_DATA.md, ARCHITECTURE_LEDGER.md (storage), BACKUP.md, agent
  ledger entry, release note, PR with before/after screenshots.

## Out of scope

- Reading the document (AI or OCR), exercising options, taxes, liquidation
  preferences, vesting with acceleration or irregular tranches.

## Risks

- A daily job that fails leaves vesting a day behind: the page shows the
  read's date.
- Large sealed documents grow `account.sqlite` and backups: capped at 10 MB.

## Progress

- [ ] Milestone 1
- [ ] Milestone 2
- [ ] Milestone 3

## Surprises
