---
slug: w1-4-paypal
status: draft
created: 2026-12-12
---

# W1.4 PayPal: which read access a personal account can get, and the plan

## Purpose

The user has a personal US PayPal account. Its payments, refunds, fees and
transfers belong in the same financial model as the banks, cards and Venmo.
PayPal's well-known APIs are built for merchants, and the roadmap warns that
merchant payment acceptance is not evidence of personal transaction-history
access. This plan records what a personal account can actually get, chooses a
route, and sets milestones. Nothing is built until it is approved, and nothing
touches the user's account until they take part.

## Requirements

- Roadmap W1.4: "validate aggregation or eligible read access for the user's
  account; implement the chosen connector and statement backfill."
- From the coordinator, 2026-12-12:
  - Research and a design-first plan only.
  - Cover which read access a personal PayPal account can get: API,
    statement exports or email.
  - Cover the trade-offs.
  - No code and no PayPal account access. Hold for approval.
- W1's done-when:
  - a tested ingestion route, or a documented coverage blocker or fallback;
  - no duplicates on repeated runs;
  - actionable failures;
  - each account shows its source and last successful collection.
  - A fallback does not count as automatic connectivity.

## What a personal account can get

Researched 2026-12-12 from public documentation only. paypal.com help pages
refused automated fetches, so the claims from them rest on search excerpts.
Check again before building.

| Route                                       | Personal account?                                                                           | History                             | Automatic?                            | Detail                                                         | Main risk                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------- |
| PayPal Transaction Search and Balances APIs | **No.** Live REST credentials need a Business account.                                      | 3 years, in 31-day windows          | Yes                                   | High: status, fee, funding instrument, balances                | Needs an irreversible upgrade to Business             |
| Plaid (the existing connector)              | **Probably.** Plaid has a PayPal account subtype, and Plaid apps report it syncing in 2025. | Unverified for PayPal               | Yes, Plaid refreshes 1–4 times a day  | Medium: no PayPal transaction ID, no fee or currency detail    | MFA and re-login breaks; a PayPal card shows up oddly |
| Activity Download (CSV)                     | **Yes**                                                                                     | 7 years, at most 12 months per file | No: the user downloads it             | High: gross, fee, net, balance, Transaction ID, funding source | Manual; column names unconfirmed                      |
| Receipt emails (`service@paypal.com`)       | Yes                                                                                         | Only from when parsing starts       | Yes, through the W1.3 Gmail transport | Medium; varies by template                                     | Scam mail sent through PayPal itself passes DKIM      |
| MX, Finicity, Akoya, SimpleFIN              | Unknown                                                                                     | —                                   | —                                     | —                                                              | No evidence of PayPal coverage                        |
| Scraping the website                        | Against PayPal's User Agreement                                                             | —                                   | Fragile                               | —                                                              | Account limits; not considered                        |

### PayPal's own APIs: Transaction Search and Balances

[Transaction Search](https://developer.paypal.com/api/transaction-search/v1)
(`/v1/reporting/transactions`) and Balances (`/v1/reporting/balances`)
authenticate with an app's client credentials on the developer's own account.

- **Eligibility.** PayPal's
  [developer policies](https://developer.paypal.com/api/rest/reference/policiesAndGuidelines)
  require "a PayPal Business Account in good standing" for live calls, and the
  [integration guide](https://developer.paypal.com/docs/integration/direct/transaction-search/)
  enables search from a business login.
- **Log in with PayPal.** Its scopes are identity only (openid, profile,
  email, address), and none reads transactions
  ([reference](https://developer.paypal.com/log-in/references.md)).
- **Upgrading to Business.** Upgrading is free but mostly cannot be undone.
  It closes the personal balance account's account and routing numbers, and
  can treat payments from friends as commercial.
- **A separate Business account** can read only its own activity, so it does
  not help.

### The CFPB's open-banking rule (Section 1033)

The rule covers digital-wallet providers, but it is enjoined and under
reconsideration
([Federal Register, Aug 2025](https://www.federalregister.gov/documents/2025/08/22/2025-16139/personal-financial-data-rights-reconsideration);
[Cozen, Apr 2026](https://www.cozen.com/news-resources/publications/2026/section-1033-compliance-date-open-banking-rule-enjoined-and-under-reconsideration)).
PayPal therefore has no enforceable duty to offer consumers a data API, and
no PayPal consumer data API was found.

### Plaid

[Plaid's account schema](https://plaid.com/docs/api/accounts/) has a PayPal
depository subtype and a PayPal credit-card subtype. Users of Plaid-based
apps reported the wallet syncing in 2025. A PayPal card account returned only
the card's payments, with its spending showing under the wallet. One user
could connect only with MFA turned off.

No primary source gives Plaid's PayPal institution ID, or says whether Plaid
reaches PayPal through an API agreement or the user's login. Our existing
Plaid connector would collect it with **no new code**, if it connects.

### Activity Download

[Activity Download](https://developer.paypal.com/reports/activity-download.md)
is available on personal accounts.

- **Formats:** CSV, TAB, PDF, QIF (USD) and IIF (US).
- **Range:** up to 12 months per file, from the last 7 years.
- **Default columns** include Gross, Fee, Net, Balance, Transaction ID,
  Balance Impact (Debit, Credit or Memo) and Currency. Payment Source is
  available but off by default.
- **Automation:** no schedule and no SFTP for consumers. It is a manual
  browser download.

### Receipt emails

Receipts come from `service@paypal.com`, DKIM-signed for `paypal.com`, and
carry a Transaction ID.

Scammers send real PayPal-generated invoices and money requests that pass
DKIM ([Malwarebytes, Apr 2026](https://www.malwarebytes.com/blog/news/2026/04/more-paypal-emails-hijacked-to-deliver-tech-support-scams)).
DKIM therefore proves that PayPal sent an email, not that money moved.

## Decisions

1. **Automatic collection.**
   - Decision: the existing **Plaid** connector, once the user confirms in
     Production that PayPal connects (milestone 1). It adds no new connector,
     job or credential.
   - Trade-off: Plaid gives no PayPal transaction ID and no fee detail, and
     its PayPal history depth is unknown.
   - Rejected:
     - Transaction Search, because a personal account cannot get live
       credentials and the Business upgrade cannot be undone.
     - Scraping, because it breaks PayPal's terms and puts the account at
       risk.
     - Other aggregators, because there is no evidence they cover PayPal.

2. **Backfill and fee detail.**
   - Decision: import the **Activity Download CSV** through a new
     `SourceAdapter` in `src/paypal/`.
   - It is the only route with full history (7 years) and PayPal's own
     Transaction IDs, fees and funding source.
   - Trade-off: it is manual, so it counts as a backfill, not automatic
     connectivity (the roadmap's own rule).

3. **One source per account at a time** (so Plaid and the CSV never both
   record the same transaction).
   - Decision: the CSV and Plaid are two sources for one PayPal account, so
     the same payment would arrive twice with different IDs.
   - Instead of matching rows across sources, **the CSV owns dates before a
     cutoff and Plaid owns the dates after it.** The cutoff is the first day
     of Plaid's history for that account, recorded when the CSV is imported.
   - Without Plaid, the CSV owns everything.
   - Trade-off: rows near the cutoff rely on the date being right. Matching
     by amount and date was rejected, because it guesses, and W2.2 already
     uses those signals for transfers.

4. **How a CSV row maps** (to be confirmed against the user's real column
   names; see milestone 1).
   - Only rows whose Balance Impact is Debit or Credit become transactions.
     Memo rows (authorizations, holds, informational lines) do not.
   - The amount is Gross, and a non-zero Fee is its own `:fee` record, as
     for Venmo. The external ID is `paypal:<Transaction ID>`.
   - Funding rows (a bank or card deposit into PayPal) and transfers to the
     bank carry `transferHint`, so W2.2 can match the bank side.
   - Only Completed rows are imported. Pending rows are left to Plaid, so a
     re-imported older file cannot turn a completed row back into a pending
     one.
   - Non-USD rows, and the currency conversions that pair with them, are
     rejected with a reason and listed in the report. A separate balance per
     currency is out of scope.

5. **Versions and re-imports.**
   - Decision: the batch version is the import time (server clock,
     milliseconds).
   - Re-importing the same file changes nothing: same content at a higher
     version.
   - An older file imported after a newer one can only differ in status.
     Since only Completed rows are imported, the one remaining case is a
     later reversal, which the report flags.

6. **How the file reaches the server.**
   - Decision: a Bank Sync control, "Import PayPal activity", that uploads
     the CSV to a `/financial` route, with its loot-core handler.
   - The sync-server guide forbids a route without a real caller, so the
     route and the control ship together.
   - The file is parsed and then discarded. It is not stored.
   - Rejected: a CLI-only import, which the user cannot reach from the app.

7. **Receipt emails.**
   - Decision: later, and optional, as a live signal on top of Plaid. It
     would reuse the W1.3 Gmail transport once that exists.
   - Only known receipt templates would be read, never invoices, money
     requests or subscription notices, because DKIM-valid scam mail exists.
   - Not part of this plan's milestones.

## Milestones

### 1. Validate with the user (needs the user; no code)

- **Change:** none. The user does the steps below and reports only yes/no
  answers and column names. No real data goes into the repo.
  - In Bank Sync on Production, connect PayPal through Plaid Hosted Link,
    with MFA on. Report whether it connects, which accounts appear
    (wallet, PayPal card), and how far back transactions go.
  - Download one month of Activity as CSV, with Payment Source ticked.
    Share the header row only, and confirm the Balance Impact and Status
    values.
- **Acceptance:** this plan's "Surprises" section records the answers, and
  decisions 1, 3 and 4 are confirmed or revised.
- **Verification:** the plan diff, reviewed by the coordinator.

### 2. CSV parser and adapter on invented fixtures

- **Change:** `src/paypal/models.ts`, `parse.ts` (CSV rows to observations or
  rejections), `source.ts` (a `SourceAdapter` with the cutoff and a report),
  and fixtures that are obviously invented.
- **Acceptance:**
  - Tests through `runSourceIngestion` on real SQLite cover:
    - gross and fee legs;
    - Memo rows skipped;
    - funding rows marked as transfers;
    - non-USD rows rejected;
    - re-importing the same file changes nothing;
    - an older file after a newer one;
    - rows after the cutoff left to Plaid.
  - Each rule has a test that fails when the rule is broken.
- **Verification:**
  `yarn workspace @actual-app/sync-server exec vitest run src/paypal`, plus
  mutation checks.

### 3. Import from Bank Sync

- **Change:**
  - `POST /financial/paypal/import`, profile-scoped through the shared
    middleware, with a size limit;
  - a loot-core handler;
  - an "Import PayPal activity" control on the PayPal row (or under
    Providers when there is no Plaid link), showing the result;
  - the account's source and last import time.
- **Acceptance:**
  - Importing the fixture CSV in a dev build creates the records.
  - Importing it again reports nothing new.
  - A bad file gives an actionable message.
- **Verification:** route tests, including a request from the wrong
  profile; desktop-client tests; and before/after screenshots on demo data.

### 4. Docs

- **Change:** `docs/big-money/PAYPAL.md`, an architecture ledger entry, the
  ROADMAP W1.4 status, the sync-server guide row, and an agent-ledger entry.
- **Acceptance:** the docs say which route is automatic (Plaid), which is a
  fallback (CSV), and what is unverified.

## Out of scope

- PayPal Transaction Search and Balances, a Business upgrade, and scraping.
- Receipt-email parsing (decision 7).
- Non-USD balances and currency-conversion accounting.
- PayPal Credit and PayPal card statements beyond what Plaid returns.
- Merchant features (Orders, Payments, invoicing).

## Risks

- **Plaid may not reach PayPal for this user**, through MFA or because of
  coverage. Then there is no automatic route, and W1.4 closes with the CSV
  as a documented fallback. Milestone 1 shows this before any code.
- **PayPal's real CSV columns may differ from the documented defaults.**
  Milestone 1 collects the header row first, and an unknown header is
  rejected, not guessed.
- **The cutoff could miss or double a day** if Plaid's first date shifts
  after the CSV import. The report shows the cutoff, and moving it would be
  a re-import.
- **Section 1033 may later require PayPal to offer a consumer API.** That
  would become a third source behind the same model. Check again when the
  reconsideration ends.

## Progress

- [ ] Milestone 1: validate with the user
- [ ] Milestone 2: CSV parser and adapter
- [ ] Milestone 3: import from Bank Sync
- [ ] Milestone 4: docs

## Surprises
