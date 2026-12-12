# Venmo from email

Status (2026-12-12): the parser and source adapter are built and tested on
**invented fixture emails only**. No Gmail access, no Google Cloud project,
and no real mail have been used. Venmo's real templates are unverified, and
the first run against the user's own mail, with them, will show how much
matches. Plan: [plans/w1-3-venmo-email.md](../../plans/w1-3-venmo-email.md).

## Shape

`packages/sync-server/src/venmo/`:

- `models.ts`
  - `VenmoEmail`: an already-decoded message (`messageId`, `receivedAt` with
    its offset, `from`, `subject`, `text`, and `authenticated`: the
    transport's DKIM verdict for Venmo's domain).
  - `VenmoEvent`: the events below.
  - `VENMO_SENDERS`: the trusted sending addresses.
- `parse.ts`: `parseVenmoEmail(email)`. It is pure, returning an event,
  `skipped`, or `rejected` with a reason.
- `source.ts`: `venmoEmailSource({ connectionId, emails, cursor,
  observedAt })`. It returns a
  `SourceAdapter`, for `runSourceIngestion`, and a `report()`.
- `fixtures.ts`: the invented emails. Names are "Test Person" and the like,
  other addresses are on example.com, and every amount and ID is made up.

Fetching and decoding mail belongs to the Gmail transport in `src/gmail/`,
which knows nothing about Venmo. Its decoder is built (see [GMAIL.md](GMAIL.md));
fetching is not. Checking a message's authenticity (DKIM) belongs there too:
the decoder sets `authenticated`, and the parser trusts no message without it,
whatever its `From` says.

## Which mail is read

- **From a trusted address:** `From`'s address part matches `VENMO_SENDERS`
  exactly, ignoring case. Today the list is `venmo@venmo.com`; check it
  against real mail with the user. These emails are parsed only when
  `authenticated` is true; otherwise they are rejected as
  `unverified-sender`.
- **Claiming to be Venmo from another address:** "Venmo" appears in `From`,
  for example `venmo@example.com` or `venmo@venmo.com.example.com`. The
  email is rejected as `unverified-sender`.
- **Anything else:** skipped and counted, not rejected.

## Events and wallet transactions

The source is `{ provider: 'venmo', connectionId }`, with one wallet account
per connection: "Venmo" (`venmo-balance`, USD).

| Email (invented template)                                   | Event                               | Wallet transactions                                                                                                                 |
| ----------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| You paid NAME $X                                            | `payment_sent`                      | −X ("NAME · note")                                                                                                                  |
| ... with "Payment method: Bank account/Card ending in NNNN" | `payment_sent` with funding         | −X, and +X `:funding` "From bank account ending in NNNN", with `transferHint`, so the wallet nets 0 and W2.2 matches the bank debit |
| NAME paid you $X                                            | `payment_received`                  | +X                                                                                                                                  |
| You paid NAME's $X request / NAME paid your $X request      | payment, `requestPaid`              | as for a payment                                                                                                                    |
| NAME requests $X / You requested $X from NAME               | `request_received` / `request_sent` | none: a request moves no money. It is listed in `report().requests`                                                                 |
| Your transfer of $X has been initiated / is complete        | `transfer_out`                      | −X with `transferHint`, pending then posted                                                                                         |
| Your instant transfer of $X is complete (with a fee)        | `transfer_out` with fee             | −(X − fee) with `transferHint`, and −fee `:fee` "Instant transfer fee": −X together, and the bank receives X − fee (unverified)     |
| You received a refund of $X from NAME                       | `refund`                            | +X                                                                                                                                  |

A payment or a refund names NAME as its counterparty, always as a `person`:
the mail does not say whether NAME is a business profile, so a payment to a
shop is a `person` too, and its refund matches it. Funding legs, transfers
and fees have no counterparty. Counterparties came with `PARSER_VERSION` 2,
and verified card funding legs with 3, so mail read before is read again as
an update, not a version conflict.

## Rules

- **Identity.** The external ID is `venmo:<family>:<ID>` from the email's
  "Transaction ID" or "Transfer ID". The family is `payment`, `transfer` or
  `refund`, so a refund that quotes its payment's ID stays a record of its
  own.
  - Several emails about one record make one event, from the newest email,
    so "completed" replaces "initiated". A transfer keeps a fee an earlier
    email stated when the newer one leaves it out.
  - "Newest" means the later `Date`, then completed over initiated, then the
    higher message ID, so the result never depends on the order mail
    arrives in.
- **No ID.** Without an ID, the external ID
  is `email:<messageId>`, the record is `unverified`, and a
  `missing-transaction-id` warning is reported.
- **Funding not stated.** If a payment does not say how it was paid, it is
  recorded as a plain wallet debit, `unverified`, with a `funding-unstated`
  warning. It may have come from a bank and be counted twice, so it goes to
  review rather than being guessed.
- **Card funding.** A card-funded payment's `:funding` leg is verified, as a
  bank-funded one is: it is what the wallet received, so the wallet nets 0.
  A `card-funding-unverified` warning says the card's charge may be more
  than +X, since Venmo may add a card fee. Transfer matching needs exact
  amounts, so a charge with a fee stays apart from the leg: the money all
  told is right, but the charge and the payment are both outflows in the
  budget, and the leg is an uncategorized inflow, until W2.2 slice 3's
  funding match links the charge to the leg. Until `PARSER_VERSION` 3 the
  leg was `unverified`; it never reached the budget, so the money all told
  was off by the payment.
- **The note is never read for fields.** The other person writes the note,
  and a line break in it could pose as a field the receipt lacks: an
  existing payment's Transaction ID, or a bank funding. So everything from
  the first `Note: ` line to the end is note text, and fields are read only
  from the lines above it. This assumes the note comes last on the receipt,
  which is unverified.
- **Money and dates.**
  - Amounts are read exactly: `$1,234.56` becomes 123456 cents.
  - An amount in another currency is rejected as `unsupported-currency`,
    never converted.
  - An amount that does not read exactly (`$12.5`) is rejected as
    `unreadable-amount`.
  - The date is the `Date` header's calendar date in its own offset. If
    Venmo stamps `Date` in UTC, an evening payment in a US time zone would
    be dated the next day. This is unverified until real mail is seen; the
    fix then is to date in the user's time zone.
- **Provenance.** Each record's `raw` keeps the event kind, the parser version
  (`PARSER_VERSION`), and the message ID, received time, `From` and `Subject`,
  plus the leg (`funding` or `fee`) where there is one. The body is not kept.
- **Batches.**
  - One batch per read, with `partial` coverage and no removals. Email never
    reports a deletion, and a refund is a new record.
  - The version is `cursor × 100 + PARSER_VERSION`. The cursor is the
    mailbox's own position when the mail was fetched (Gmail's `historyId`),
    which the transport passes and which must never decrease for a
    connection.
  - The version does not come from `Date` headers. The sender sets those,
    and a read of older mail would send the version backwards, so that
    read's changes would be ignored as stale.
  - Re-reading the same mail at a later cursor changes nothing. A new
    `PARSER_VERSION` (below 100) reads it at a higher version, so a changed
    reading replaces the old one instead of conflicting with it.
  - A read with no Venmo mail sends no batch. A read whose Venmo mail was
    all rejected sends a batch with only its rejections.
- **What is refused rather than guessed.**
  - An email that matches no known subject: `unknown-template`.
  - An email whose subject two templates could read, for example a display
    name made of another template's words ("You paid Test paid you $5.00"):
    `ambiguous-template`.
  - A labelled line (Transaction ID, Payment method, and so on) seen twice
    above the note, or both a Transaction ID and a Transfer ID:
    `ambiguous-template`.
  - An instant transfer whose fee is not less than its amount:
    `unreadable-amount`.
  - A zero amount, a signed amount, or leading zeros: `unreadable-amount`.
  - A subject over 300 characters or a body over 20,000:
    `oversized-message`. These are checked before any pattern runs.

## The report

`report()` describes the latest read:

- `senders`: the trusted addresses;
- `read` and `skipped`;
- `rejected`, each with `messageId`, `reason`, and the `subject` for an
  unknown or ambiguous template, so a new template can be recognized;
- `warnings`: `missing-transaction-id`, `funding-unstated` and
  `card-funding-unverified`;
- `requests`.

Rejections are also in the batch's `rejected`, so ingestion reports them.

## Not done, or not verified

- **Real Venmo emails.** The templates, the sender list, and whether
  receipts state the funding source are all unverified. Real mail that does
  not match is rejected as `unknown-template`, not misread.
- **Email is not complete history.** Deleted or filtered mail means missing
  records, and nothing shows the gap. Venmo's CSV statements could fill it
  later.
- **Where the note sits.** Fields are read only above the first `Note: `
  line. If real receipts put fields after the note, those fields would be
  lost (as note text), not misread.
- **Fees (guesses).**
  - An instant transfer is read as fee-inclusive: the wallet loses X and the
    bank receives X − fee. If Venmo instead takes the fee on top, the wallet
    would really lose X + fee.
  - A card-funded payment may carry a fee of about 3%, so its funding leg
    goes to review.
  - Real mail, and the bank's own deposit and card charge, will settle both.
- **Dates.** The date is the `Date` header's calendar day in its own offset.
  If Venmo stamps mail in UTC, an evening payment in a US time zone lands on
  the next day.
- **Replayed receipts are not caught yet.** A genuine receipt someone
  forwards unchanged passes DKIM and the sender list. The connector must
  check that the decoded `recipient` is the account's own address
  (GMAIL.md, Open risks).
- **No connector yet.** There is no Gmail transport, refresh job or Bank Sync
  row. They need the user's Gmail authorization.
