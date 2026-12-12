---
slug: w1-3-venmo-email
status: milestones 1–3 done on fixtures; connector waits on the user
created: 2026-12-12
---

# W1.3 Venmo from email: parser and source adapter

## Purpose

The user wants Venmo money movements in Big Money. Venmo offers no personal API, and the roadmap prefers Gmail ingestion: Venmo emails a receipt for each payment, transfer and refund. This plan builds the part that needs no account access: turning one Venmo email into normalized records, and a batch of them into a `SourceBatch` for the financial module. It is tested only on invented fixture emails. When it is done, a Gmail connector (planned separately, with the user) only has to fetch messages and hand them over.

## Requirements

- From ROADMAP W1.3: "ingest relevant Venmo emails, retain message provenance, and distinguish payments, requests, fees, refunds, and transfers."
- From the coordinator (2026-12-12): groundwork without the user. That means a design-first plan, then "the email parser and source adapter, tested on invented fixture emails only." No Gmail authorization, no Google Cloud project, no real mail.
- From W1's done-when: repeated runs do not duplicate records, and failures are actionable.
- From sync-server's guide: a new source is a `SourceAdapter` beside its connector. It only normalizes, and never writes the ledger. Money is exact.

## Decisions

Each decision gives a recommendation and the alternative it rejects. The coordinator approves these, or picks the alternative, before Milestone 1.

1. **Where the code lives.**
   Decision: `packages/sync-server/src/venmo/`.
   - `parse.ts` is pure: one email in, one `VenmoEvent` or a rejection out.
   - `source.ts` holds the adapter: events in, `SourceBatch` out.
   - `models.ts` holds the types.
   - The Gmail transport, later, goes in `src/gmail/` and knows nothing about Venmo.
     Trade-off: two modules instead of one. Rejected: one `gmail-venmo` module, because it would tie a parser that can be tested without Gmail to Gmail's API, and a CSV statement import (Venmo's documented export) could not reuse the parser's event model.

2. **What the parser takes.**
   Decision: a minimal, already-decoded message: `{ messageId, receivedAt, from, subject, text, html? }`. Decoding MIME, base64 and quoted-printable is the transport's job.
   Trade-off: the Gmail connector must decode. Gmail's API already returns decoded parts, so this is a small cost. Rejected: raw RFC 822 input, which would need a MIME library (a new dependency) in a module that does not fetch mail.

3. **Who sent it.**
   Decision: only messages from Venmo's sending address are parsed, matched exactly on the address part of `From`. Everything else is skipped and not counted as rejected. A message that claims to be Venmo by display name alone is rejected as `unverified-sender`.
   Trade-off: a new Venmo sending address needs a code change. Real mail will show which addresses Venmo uses. They are a list in `models.ts`, to be checked with the user before the connector ships.

4. **What becomes a transaction.** The account is one wallet account per connection, "Venmo".

   | Email                                      | Event                          | Wallet observation                                                                                            |
   | ------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------- |
   | You paid X                                 | `payment_sent`                 | −amount                                                                                                       |
   | X paid you                                 | `payment_received`             | +amount                                                                                                       |
   | X requests / You requested                 | `request_*`                    | none: a request moves no money; kept as a non-ledger event for review                                         |
   | X paid your request / You paid X's request | `payment_*` (with request id)  | as for payments                                                                                               |
   | Transfer to bank initiated or completed    | `transfer_out`                 | −amount, `transferHint: true` (W2.2 matches it with the bank deposit)                                         |
   | Instant transfer fee                       | `fee`                          | −fee, its own observation                                                                                     |
   | Refund                                     | `refund`                       | +amount                                                                                                       |
   | Payment funded by a bank or card           | `payment_sent` with `fundedBy` | −amount, plus +amount `funding_in` with `transferHint: true`, so the wallet nets 0 and the bank debit matches |

   Trade-off: the funded-payment pair adds records, but without it a bank-funded payment counts twice, once in the bank and once in Venmo. Rejected: skipping funded payments, which would lose the payee and note.

5. **Identity and duplicates.**
   Decision: the `externalId` is Venmo's transaction ID from the email when it has one, otherwise `email:<messageId>`. A second email about the same transaction (initiated, then completed) updates the same record: pending, then posted.
   Trade-off: if Venmo's ID is missing from a template, duplicates across emails are possible. The parser reports `missing-transaction-id` as a warning count so this is visible.

6. **Provenance.**
   Decision: each observation's `raw` keeps the event kind, the parser version, and the Gmail message ID, received time, `From` and `Subject`. The body is not kept. The payee name and note go into `description`, as the budget needs them.
   Trade-off: re-parsing an old email needs it fetched again. Rejected: storing bodies, which keeps more personal text than any feature uses. `raw` is sealed by the vault either way.

7. **Dates and money.**
   - Money: amounts are read exactly, as `$1,234.56` → minor units via `financial/money.ts`. USD only; another currency is rejected, never converted.
   - Dates: the calendar date is the email's `Date` header in its own offset. A Venmo receipt is sent when the money moves, so this is the transaction date.

8. **Coverage and versions.**
   - Coverage: each batch is `partial` with no removals. Email never reports a deletion, and a refund is a new record.
   - Version: the latest `receivedAt` in the batch, as milliseconds, so it stays the same when the same messages are read again and grows with new mail.
   - **Changed in review (2026-12-12):** the version is instead `cursor × 100 + PARSER_VERSION`, where the cursor is the mailbox's own non-decreasing position. A `Date` header is set by the sender, and a read of older mail would have sent the version backwards. See VENMO.md.

9. **Templates that change.**
   Decision: an email from Venmo that matches no known template is `rejected` with reason `unknown-template`, and its subject is kept for the report. Nothing is guessed. Each fixture is named after the template it stands for, so a new real template means a new fixture and parser case.

## Milestones

### 1. Event model and parser

- Change: `src/venmo/models.ts` and `parse.ts`, with invented fixture emails in `src/venmo/fixtures/`. The fixtures use made-up names, amounts and IDs, are written by hand, and are not copied from any real email.
- Acceptance:
  - every row of decision 4 parses to its event, with an exact amount, date and ID;
  - a non-Venmo sender is skipped;
  - a spoofed display name, an unknown template, a non-USD amount and an unreadable amount are each rejected with their reason.
- Verification: `yarn workspace @actual-app/sync-server exec vitest run src/venmo`. Each rule has a test that fails without it, checked by mutation.

### 2. Source adapter

- Change: `src/venmo/source.ts`, which turns events into a `SourceBatch` for one wallet account and runs through `runSourceIngestion` in the test.
- Acceptance:
  - a mixed fixture inbox ingests into the expected observations;
  - a replay is all unchanged;
  - "initiated" followed by "completed" updates one record from pending to posted;
  - a funded payment nets to zero in the wallet and marks its funding leg as a transfer;
  - requests create no transactions;
  - rejections are reported, not ingested.
- Verification: the same vitest command, using real SQLite storage as in `financial/` tests. Plus `yarn typecheck` and `yarn lint:fix`.

### 3. Docs

- Change: a `docs/big-money/VENMO.md` contract (events, mapping, provenance, what is unverified), an ARCHITECTURE_LEDGER entry, and ROADMAP W1.3 progress.
- Acceptance: the docs say plainly that the templates are invented and unverified until real mail is checked with the user.
- Verification: `yarn lint:fix` clean.

## Out of scope

- Gmail authorization, a Google Cloud project, fetching or decoding mail, and any real mail. These wait on the user.
- A connector, refresh job, or Bank Sync row for Venmo. They come with the Gmail transport.
- The scheduled scraper the roadmap mentions (experimental, separate plan).
- Venmo CSV statement import. The event model is shaped so it can reuse the parser later.
- Categorizing Venmo payments, which belongs to W3.

## Risks

- **Invented templates may not match Venmo's real emails.**
  - The parser would then reject real mail as `unknown-template`. Nothing is guessed, so no wrong records result.
  - The first run against the user's mail will show how much matches. Fixing that is expected work, not a surprise.
- **Email is not complete history.** Deleted or filtered mail means missing records, and nothing in the mail can show the gap. The docs say so, and a later CSV import can fill gaps.
- **Funded payments may not say their funding source in every template.** Then the pair cannot be built: the payment is ingested as a plain wallet debit, and the event is flagged for review rather than guessed.

## Progress

- [ ] Decisions approved
- [ ] Milestone 1
- [ ] Milestone 2
- [ ] Milestone 3

## Surprises
