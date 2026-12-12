# 2026-12-12 — W10 M4.1: event alerts and `transaction.large` (`claude/alerts-m4-1-large-transactions`)

- **Scope/branch:** `claude/alerts-m4-1-large-transactions`, from main
  6d800fcf2. This builds plan `plans/alerts.md` M4, decisions 2 and 6, as
  approved by the coordinator after #94.
- **Changes:**
  - **Financial (W2):** `financial_transactions.first_seen_at`, insert-only,
    from migration `1797500000000-financial-first-seen`. Existing rows get
    the migration time. The service adds `transactionsFirstSeenSince` and
    `transactionsById`. FINANCIAL_DATA documents the column, with why it
    stays unsealed. The decision is architecture ledger L025.
  - **Alerts:**
    - event reports and `applyEvents`;
    - `alert_subject_marks`, from migration `1797500000100-alert-subject-marks`;
    - the sweep's 7-day `expireEvents`;
    - the pure `sources/transaction-large.ts` and `readers.ts`, which gathers
      its facts;
    - `background-jobs.ts` adds the report to each evaluation.
  - **Client:** the loot-core `TransactionLargeAlert` type. The inbox row
    shows the merchant, the amount in its currency, and the account with
    "still pending" when it is. It has Dismiss and no "Open Bank Sync".
  - **Docs:** ALERTS.md, plans/alerts.md progress (two refinements: marks
    per connection, and transfers the bank names), and a release note.
- **Coordination:** before writing migrations I merged main 6d800fcf2 and
  checked the open PRs. #93 (W2.3 replace) adds no migration and no ledger
  number. #92's migration is 1797340000000. This branch takes
  1797500000000, 1797500000100 and L025.
- **Review fixes (coordinator's review at 1fc6abd9f):**
  - **First import:** a connection's cutoff waits for transactions
    delivered (the financial service's `connectionsWithTransactions`) or 7
    days after linking, because a bank's first refresh can work and return
    nothing. Plaid's update status was not used: the Item metadata it would
    live in is replaced when investments are added.
  - **Cap:** at most 5 alerts per connection per evaluation, and one batch
    alert for the rest.
  - **Variant:** a neutral `event`; the plain key is documented in L025,
    with an HMAC planned for M4.2.
  - **Known limits:** two documented limits with strict `it.fails` tests.
  - **Merchant:** an empty merchant shows as "Large transaction".
- **Checks:** see the PR. Every new test was red under a deliberate break
  before the final run:
  - no connection mark (11 red);
  - no date window;
  - no transfer-match check;
  - no removed check;
  - no transfer hint;
  - a resolved event reopened;
  - an update counted as changed;
  - `first_seen_at` overwritten on update;
  - "Open Bank Sync" on a charge;
  - a minus sign kept in the amount;
  - after the review: readiness on a first success (2 red), no 7-day
    fallback, no cap, batch coverage ignored, and no merchant fallback.
- **Remaining:** M4.2 (settings, thresholds, `balance.low`), M4.3 (the
  settings screen), M4.4 (`summary.daily`). M3 waits on the owner's Bark
  decision.
