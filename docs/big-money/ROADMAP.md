# Big Money Workstreams

This is the product roadmap for the Big Money fork of Actual Budget. Use it to
scope implementation and identify dependencies. Workstream milestones below are
planning targets, not claims of completed features or assigned agent tasks.

## Direction and Decisions

- Personal use comes first: one local deployment and one primary user initially.
- Preserve a path to independent users and selectively shared financial data.
- Reuse Actual's financial engine while building our own interface and features.
- Target banks, credit cards, Fidelity, Venmo, and PayPal as financial sources.
- Prefer Gmail ingestion for Venmo; investigate scheduled authenticated scraping
  as a supplement. CSV is a reconciliation/backfill fallback.
- Categorization may use a local model that runs intermittently. The application
  must work when inference is unavailable.
- Portfolio management, subscriptions, profiles, and visual redesign are separate
  workstreams, with shared data contracts rather than one large feature branch.
- Portfolio work starts with visibility, analysis, and proposed allocation changes.
  Trade execution needs a separate user decision and scope.
- **Plaid is the only way to connect accounts (owner, 2026-12-14).** Big Money
  is positioned like Copilot Money: connect institutions once through Plaid
  (bank accounts, cards, investments, loans) and the app keeps them current.
  Actual's own bank-sync providers (GoCardless, SimpleFIN, Pluggy.ai, Enable
  Banking, Akahu), its provider setup, its automatic sync interval and the
  per-account link/sync-with-provider choices are out of the UI; one
  Connections page replaces Bank Sync. Hand-entered accounts and file import
  stay as secondary ways in. The provider code itself was removed from the
  server, loot-core, the app, the API and the CLI on 2026-12-20 (owner). An account a budget still has on Actual's sync keeps
  "Unlink account", which makes it a plain account. W2.3's "replace Actual's
  own bank sync" is dropped for the same reason.

## Current Baseline

The fork began at Actual stable `v26.11.0`. The first Plaid infrastructure commit
is `e0a19afb2`: server authentication routes, encrypted provider storage, account
and product records, incremental transaction retrieval, investment/liability
retrieval, and signed webhook intake. See [PLAID.md](PLAID.md) for implementation,
setup, and limitations; inspect source before changing its behavior.

Live Sandbox/Production linking is not yet verified. A connection UI and projection
into Actual's budget ledger remain unfinished.
Verified webhooks are stored and queue a background refresh; each Plaid Item is
also refreshed on a schedule.
Inherited Actual features are a starting point; confirm their behavior before
rebuilding functionality that already exists.

## Workstreams and Milestones

### W1. Connectors and Ingestion

**Owns:** provider authorization, source collection, scheduling, reconnect flows,
source identifiers, capability discovery, and connection health.

- **W1.1 — Working bank/card connection:** complete live Sandbox validation, then
  a user-authorized real connection; expose account selection and reconnection;
  add durable refresh jobs with retries, idempotency, and visible freshness/errors.
- **W1.2 — Fidelity:** validate the specific Fidelity accounts, Plaid Investments
  access, holdings, activity, and available history; provide explicit backfill
  and unsupported-account behavior.
- **W1.3 — Venmo:** authorize Gmail, ingest relevant Venmo emails, retain message
  provenance, and distinguish payments, requests, fees, refunds, and transfers.
  Test historical coverage. Investigate a scheduled scraper for missing details,
  with credential/session storage, expired-login/MFA handling, retry limits, and
  a visible last-success state. Mark the scraper experimental until validated.
- **W1.4 — PayPal:** validate aggregation or eligible read access for the user's
  account; implement the chosen connector and statement backfill. Merchant payment
  acceptance is not evidence of personal transaction-history access.

**What the user must do next (2026-12-12).** Everything left in W1.2–W1.4
waits on the steps below; the agent-side groundwork is merged. Keep every
key, secret and token in the local `.env.plaid` (or the Google equivalent)
on your machine. Never paste one into chat, an issue, a PR or a commit.
Report answers as yes/no, counts, dates and column names only.

_W1.2 Fidelity — needs Plaid Production:_

1. In the Plaid Dashboard, request Production access with the Transactions
   and Investments products, and finish Plaid's company and use-case
   questions.
2. Once approved, put the Production client ID and secret into
   `.env.plaid` yourself and set `PLAID_ENV=production`. Keep the Sandbox
   values somewhere you can restore them.
3. Restart the server with `.env.plaid` loaded, open Settings → Bank Sync,
   choose **Connect a bank**, find Fidelity and sign in on Plaid's page.
   If Plaid asks for an OAuth redirect for Fidelity, register the HTTPS
   redirect URI in the Dashboard first and set `PLAID_REDIRECT_URI`.
4. On the Fidelity row, use **Load history**. Then tell the coordinator,
   per account type and without balances or names: did it appear, does it
   show holdings or say why not, and how far back does activity go?

Unblocks: the W1.2 acceptance (the user's own Fidelity accounts, holdings,
activity and history depth), and the W1.1 "real connection" item. Before a
coverage report runs against Production, an agent must lengthen the
`plaid:check-investments` retry budget (PLAID.md).

_W1.3 Venmo — needs Gmail authorization:_

1. Create a Google Cloud project for this server only, and enable the
   Gmail API in it.
2. Configure the OAuth consent screen as External, in Testing, and add
   your own Gmail address as the only test user. Request only the
   read-only Gmail scope. In Testing, Google expires the authorization
   after 7 days, which is acceptable for validation.
3. Create an OAuth client and keep its ID and secret in a local env file
   on the server, as for Plaid. An agent then builds the fetch and
   connector against it; you click through Google's consent page
   yourself.
4. Answer: does this Gmail account fetch mail from other accounts by POP,
   or hold imported mail? (GMAIL.md, Open risks.)
5. Once mail can be read, let an agent compare Venmo's real templates,
   sender addresses and DKIM signatures (`h=` covering `To`, no `l=`)
   against the parser, reporting only template names and yes/no answers.

Unblocks: fetching from Gmail, the Venmo connector and refresh job, the
Bank Sync row, and the historical coverage test. Steps 4 and 5 decide
whether the delivery-block check and recipient check can be enforced.

_W1.4 PayPal — needs the user's PayPal account (plan
`plans/w1-4-paypal.md`, milestone 1):_

1. After W1.2 step 2 (Production keys), connect PayPal in Bank Sync
   through Plaid, with MFA on. Report whether it connects, which accounts
   appear (wallet, PayPal card) and how far back transactions go.
2. On paypal.com, download one month of Activity as CSV with Payment
   Source ticked. Share the header row only, never a data row.
3. Confirm the values you see in the Balance Impact and Status columns.

Unblocks: the PayPal route decision (Plaid, CSV, or both with a cutoff),
then the CSV parser, which waits on the real header row, and the import
control on Bank Sync.

**Done when:** each target source has a tested ingestion route or a documented
coverage blocker/fallback; repeated runs do not duplicate source records; failures
are actionable; each account shows the source and last successful collection.
A fallback does not count as automatic connectivity.

**Dependencies:** W2 defines the ingestion contract; W8 provides job operations
and credential recovery. Independent connector work can proceed in parallel.

**W1.1 kickoff delivered:** `bin/setup-plaid-sandbox.sh` guides developer-account
and key setup; `plaid:check` validates Link creation and synthetic bank/account/
transaction access with cleanup. Automated tests cover success, Production refusal,
and failure cleanup. Live execution awaits the user's Sandbox keys. Connection UI,
background refresh, and the other W1 milestones remain open; this is not a claim
that W1.1 or W1 is complete.

**W1.1 refresh core (PR 1a):** the provider-neutral connector contract and
`connectors.refresh` job definition (`src/connectors/`, ledger L009) and the
Plaid connector are implemented and tested on fixtures: product-aware
collection, no duplicates on rerun, failed ingestion retried, and errors
mapped to actions. Plaid Items are profile-owned since W6.1 (ledger L010);
PR 1b registers the job, resolving its `{ kind: 'profile' }` owner straight to
the connector's scope, schedules every Item, and queues a refresh from
webhooks.

**W1.1 Connections UI (PR 2):** Settings → Bank Sync shows each connection
with its health computed from the refresh job (no stored health table), a
Refresh now route, Connect and Reconnect through Hosted Link in a new tab,
and Disconnect. Exercised on Sandbox: a refresh succeeded, then a
Sandbox-forced login expiry showed `! login expired` with Reconnect.

**W1.1 status (2026-12-09): closed by the coordinator on Sandbox evidence.**
A Plaid bank or card connects, refreshes in the background, reports its
health, and fills the budget accounts the person chooses.

Delivered (all merged to `main`):

| PR       | What it delivered                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| #16, #17 | Connector contract, Plaid refresh connector, no retry on data that does not decrypt                                                |
| #20      | `connectors.refresh` job with schedules and webhook-queued refreshes                                                               |
| #27, #28 | Connections section: health, Connect and Reconnect through Hosted Link, Refresh now, Disconnect, waits that survive session expiry |
| #25, #26 | Several bank accounts can feed one budget account (with W6)                                                                        |
| #29, #30 | Account mapping screen; unmap; re-map without duplicates or deletions of kept rows                                                 |

Acceptance evidence:

- **Repeated runs do not duplicate records.** Connector fixture tests, and coordinator tests of re-mapping on a real budget.
- **Failures are actionable.** Plaid errors map to Reconnect, Refresh now, or a server message. A Sandbox-forced login expiry showed `! login expired` with Reconnect.
- **Each connection shows its source and last successful collection.** Shown on Bank Sync.
- **Mapping works on a local Sandbox server.**
  - Two bank accounts fed one budget account.
  - A new zero-balance account was created.
  - "Don't import", then mapping again.
  - An explicit start date.
- **Checks.** Typecheck, lint, and `yarn test --no-cache` 10/10 on each merge.

Not verified, or not done, for W1.1:

- **Unverified:**
  - A live Hosted Link round trip. Sandbox Items here were seeded by token exchange; Connect was exercised only as far as opening Hosted Link in a new tab.
  - Live webhooks. Verification and queueing are tested on fixtures; no public webhook URL was configured.
  - A live bank sync after a re-map. The Sandbox Item's login had expired; the rules are covered by router and coordinator tests.
  - A real (non-Sandbox) connection the user authorizes.
- **Done since (2026-12-12): per-account freshness.**
  - Each account in a connection's Accounts list shows when a refresh last
    brought it.
  - An account the last refresh left out is flagged, on the account and in
    the row's summary.
  - Include/ignore is covered by "Don't import".

**W1.2 Fidelity status (2026-12-12): the engineering is done on Sandbox
evidence; acceptance waits on the user.** A brokerage connection brings its
securities, holdings and investment activity into the portfolio model. It
re-reads a month of activity daily and loads two years on request. It says
why an investment account has no holdings, and can add Investments to a
connection linked without them. The plan follows the approved W5 plan's
model (section 3): W1.2 built the ingest half of W5.1. Holdings and activity
never become budget rows.

Delivered (all merged to `main`):

| PR  | What it delivered                                                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #32 | `plaid:check-investments`, a Sandbox coverage check for holdings, activity and history                                                                     |
| #35 | Investments and Liabilities asked as consent at Link, not initialized; manual routes refuse a product the Item was not initialized with (billing decision) |
| #38 | Portfolio contract, exact quantity and price types, `financial/portfolio` storage owned by the profile (L013)                                              |
| #39 | Plaid adapter for securities, holdings and activity                                                                                                        |
| #41 | Daily trailing-month activity re-read; activity missing from a re-read window is flagged for review, never deleted                                         |
| #43 | `plaid.activity-backfill` job and **Load history** on Bank Sync, two years back in 180-day chunks                                                          |
| #44 | Holdings status per investment account; **Add investments**, with **Allow investments** when Plaid needs consent                                           |

Acceptance evidence (Sandbox, `ins_109508` and `ins_109511`):

- **Plaid Investments access, holdings and activity.** The adapter stored 2
  holdings snapshots with 13 positions in 13 securities and 1,169 activity
  records, with no rejections (#39).
- **Repeated runs do not duplicate records.**
  - A replay of the adapter was unchanged (#39).
  - A re-read of an activity window was all unchanged (#41).
  - An identical holdings re-read writes nothing (#38).
- **Available history and explicit backfill.**
  - A 700-day read joined the daily window into one: 1,121 records (#41).
  - On a local Sandbox server, **Load history** went from Nov 2026 back to
    Dec 2024 in about 5 s (#43).
- **Unsupported-account behavior.**
  - An investment account without holdings says why.
  - On a local Sandbox server, **Add investments** on a Transactions-only
    Item brought its holdings and started its activity (#44).
  - Plaid's unsupported and consent answers change nothing (fixture tests).
- **Failures are actionable.**
  - A refused or failed history load says so, with Load history again.
  - Consent leads to **Allow investments**.
  - A bank without investments says so.
- **Each connection shows its source and last successful collection,** and
  how far back its activity goes.
- **Checks.** Typecheck, lint, and `yarn test --no-cache` 10/10 on each merge.

Not verified, or not done, for W1.2:

- **Waiting on the user:**
  - Validating the user's own Fidelity accounts, which is the first clause of
    W1.2. That covers which accounts Plaid reaches, their holdings, activity
    and real history depth.
  - This needs Plaid Production access and a Fidelity link the user makes.
    Real Fidelity coverage is unverified until then.
- **Unverified:**
  - The consent path against a real refusal (Sandbox does not enforce
    consent).
  - Live Hosted Link and live webhooks, as for W1.1.
- **Not done:**
  - Investment accounts as off-budget tracking accounts, and everything
    after ingest, belong to W5.1 proper.

**W1.3 Venmo status (2026-12-12): parser and source adapter built on invented
fixtures.** See [VENMO.md](VENMO.md) and `plans/w1-3-venmo-email.md`.

- **Done:**
  - Gmail message decoding (`src/gmail/`, [GMAIL.md](GMAIL.md), #59), on
    invented message resources: headers, charsets, HTML to text, the one
    recipient, and Gmail's own DKIM and DMARC verdict.
  - `parseVenmoEmail` covers payments, requests, transfers, instant-transfer
    fees and refunds, with an exact sender check.
  - `venmoEmailSource` maps them onto one wallet, with transfer hints and a
    funding leg for bank-funded payments.
  - Message provenance without bodies.
  - A rejection report listing the trusted senders and the subjects of
    unknown templates.
- **Waiting on the user:**
  - Gmail authorization and a Google Cloud project.
  - Checking the templates and sender list against the user's real mail.
  - Testing historical coverage.
- **Not done:** fetching from Gmail, the connector and refresh job, the
  Bank Sync row, and the scraper investigation.

### W2. Financial Data and Reconciliation

**Progress (2026-11-12):** W2.1's internal model/storage contract is implemented
in `packages/sync-server/src/financial/`. See [FINANCIAL_DATA.md](FINANCIAL_DATA.md)
for the connector sequence, exact money/identity rules, and ledger projection
contract. Synthetic tests verify replay and pending/posting/removal behavior.
The W2.2/W2.3 workflows remain open; the workstream's full acceptance gate is
not complete.

**Progress (2026-12-06):** stored Plaid accounts and transactions now flow into
the financial module through a source adapter interface after each sync. An
authenticated financial API lists accounts and maps them to Actual accounts with
an import start date. The app's Bank Sync now applies the ledger plan to
mapped accounts: it adds, posts, updates and removes rows, marks pending ones,
and keeps the user's category, payee and notes (see "Ledger Coordinator" in
FINANCIAL_DATA.md). The mapping screen and pending-aware totals remain.

**W2.2 slice 1 status (2026-12-12): balances and transfers between the
user's own accounts are done on fixture evidence and a Plaid Sandbox sync.
The user's own institutions are unverified, and the rest of W2.2 is not
started.** Plan:
`plans/w2-2-reconciliation.md` (D1–D4 chosen by the user on 2026-12-11, D5
the recommended 5 days). Each mapped budget account gets a Starting Balance
that follows the bank until reconciled. Each sync compares the budget with
the bank, and the account page shows the difference. Transfers between two of
the user's accounts are matched on the server, linked once in the budget, and
can be reviewed and undone in the review queue.

Delivered (all merged to `main`):

| PR  | What it delivered                                                                                                                                           |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #36 | Bank balances in the source contract and storage; Starting Balance rows that follow the bank until reconciled; the balance check in each sync result (L015) |
| #40 | The balance check on the account page (desktop and phone), and **Add an adjustment** where no Starting Balance follows the bank (D2)                        |
| #42 | Transfer matching on the server; links made in the budget the way "Make transfer" does; the user's own unlinks become rejections (L016)                     |
| #45 | Transfers in the review queue: proposals, held links with their reason, recent automatic links, pairs inside one budget account (D4), and Undo              |

Acceptance evidence (fixtures, a local server, and one Plaid Sandbox run):

- **Balances reconcile or explain their difference.**
  - The Plaid adapter reads `balances.current`, negates cards and loans, and
    rejects sub-cent amounts (fixture tests, #36).
  - Coordinator tests on a real test budget (#36):
    - the Starting Balance follows the bank until reconciled;
    - none is written where the account has history of its own;
    - two devices never write two.
  - The balance check and **Add an adjustment** were exercised in a dev
    build on the demo budget, with bank balances set by hand (#40).
- **A transfer is counted once, with its evidence recorded.**
  - Detection tests (#42):
    - only opposite amounts in two of the user's accounts, at most 5 days
      apart, pair;
    - equal charges never pair;
    - an ambiguous pair is proposed rather than linked.
  - Coordinator tests on a real test budget cover linking, unlinking that
    gives back payee and category, and waiting for another device (#42).
  - On a throwaway local server, fixture bank rows went through a real
    ledger sync (#45):
    - the sync made one proposal, two automatic links and one pair inside
      one account;
    - **Link** took both rows out of the category queue (8 → 6);
    - **Undo** put them back.
- **Undo and manual correction.**
  - A decision made on an old list is refused (stale revision).
  - Undo of "Link anyway" gives back the categories.
  - A link the user undoes in the budget is never made again (#42, #45).
- **Checks.** Typecheck, lint, and `yarn test --no-cache` 10/10 on each
  merge.
- **Plaid Sandbox run (2026-12-12).**
  - Setup: a local server with the Sandbox keys, a throwaway account, and
    one Sandbox Item seeded by token exchange (no hosted sign-in). It used
    Plaid's custom Sandbox user: checking, savings and a card, with 8
    invented transactions including a transfer to savings and a card
    payment.
  - Mapping the three accounts in Bank Sync and running a sync gave:
    - 8 transactions and 3 Starting Balances;
    - each account matching the bank (difference 0), card owed amount
      included;
    - both pairs linked automatically, and nothing else paired.
  - Review showed the two links with the bank's descriptions, at desktop
    and phone width.
  - **Unlink** on the savings pair gave both rows back to the category
    queue (4 → 6). The next sync did not link them again.
  - Disconnect removed the Item. No bug was found.
  - Screenshots are in `docs/pr-evidence/w2-2-sandbox/`.

Not verified, or not done, for W2.2:

- **Waiting on the user's own institutions:**
  - Whether `current` includes pending transactions, and how old Plaid's
    cached balance is. Sandbox has no pending rows and returns the balance
    it was given, so the Sandbox run below can't answer either.
  - Transfer detection on real bank descriptions and Plaid categories
    (`transferHint`), and the 5-day window (D5) against real ACH timing.
    Sandbox showed only 1-day gaps.
  - These need the user's own link.
- **Unverified on screen:**
  - **Categorize both** and **Delete both** (component tests only).
  - The balance check's "Waiting for another device".
  - Transfer rows held as reconciled or split.
- **Not done in this slice:**
  - A link the user makes by hand between two bank rows is not recorded on
    the server, so the pair can still be listed as a proposal.
  - Refunds and reimbursements are slice 2, below. Not started: wallet
    funding and withdrawals, split purchases shared with others, card
    settlements beyond a payment between two linked accounts, and matching
    two sources' observations of one payment.
  - Balance history is kept from the first refresh after 2026-12-15 (one
    balance per account and day); earlier days cannot be recovered.
  - W2's own gate (bank, card, Venmo and PayPal fixtures replayed without
    duplicated spending) runs on fixtures since W2.3 slice 3. Running it
    on the user's real sources waits on W1.3 (Gmail) and W1.4 (PayPal).

**W2.2 slice 2 status (2026-12-12): refunds and repayments net out in the
purchase's category, on fixture evidence and a Plaid Sandbox run with
invented Venmo mail. The user's own institutions are unverified.** Plan:
`plans/w2-2-refunds.md` (decisions 1–7 chosen by the user, shares capped at
½ to ⅙ by the coordinator). The server matches an inflow to the purchase it
pays back; the budget gives the inflow the purchase's category, so the
purchase nets out where it was spent. Matches can be reviewed, picked by
hand with **Pays back…**, and undone.

Delivered (all merged to `main`):

| PR  | What it delivered                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #54 | A counterparty on each observation (Plaid merchant or counterparty, Venmo person), for matching                                                        |
| #55 | Refund and repayment matching on the server: full unique same-merchant refunds linked, the rest proposed; decisions, picks and a purchase's cap (L020) |
| #58 | Matches applied in the budget: the purchase's category on the inflow, a split purchase mirrored onto a full refund, Undo giving the category back      |
| #60 | The Refunds and repayments review section, **Pays back…** on money in, and Undo of decisions and picks                                                 |

Acceptance evidence (fixtures, a local server, and one Plaid Sandbox run):

- **A refund nets out in the purchase's category.**
  - Detection tests (#55): only the full, unique, same-merchant refund in the
    same account is linked without asking; partial and cross-account
    refunds, and two same-amount purchases at one merchant, are proposed.
  - Coordinator tests on a real test budget (#58): the inflow takes the
    purchase's category, follows a recategorized purchase, mirrors a split
    purchase, and gives its own category back on Undo; held cases
    (reconciled, off-budget, split, transfer) change nothing.
- **A repayment is proposed and nets out once matched.**
  - Only a person paying back the purchase or an even share of it (½ to ⅙)
    within 60 days is proposed, never linked (#55).
- **Review, manual correction and Undo.**
  - A decision on an old list is refused; Undo restores what the match
    was; Undo of a pick restores what the pick replaced (#60).
  - On a throwaway local server with fixture rows (#60): Match, Unmatch,
    a refused pick, a held pick, and Undo.
- **Checks.** Typecheck, lint, and `yarn test --no-cache` 10/10 on each
  merge.
- **Plaid Sandbox run with invented Venmo mail (2026-12-12).**
  - Setup: a local server with the Sandbox keys, a throwaway account, and
    one Sandbox Item seeded by token exchange, as in #51. It used Plaid's
    custom Sandbox user with a checking account and a card: SANDBOX
    OUTFITTERS −84.50 and its refund +84.50, SANDBOX BISTRO −120.00,
    SANDBOX GROCER −63.20. Two invented Venmo emails went through the
    Venmo source: a request to "Test Person B" for 60.00, and their
    payment of it.
  - The three accounts were mapped and synced: 7 rows. The purchases were
    categorized (OUTFITTERS General; BISTRO, GROCER and coffee Food).
  - The Venmo payment was proposed as half of the dinner. **Match** gave it
    Food: Food spent went from 187.70 to 127.70.
  - The refund was not proposed: Sandbox gave neither OUTFITTERS row a
    merchant, so the refund had no counterparty to match on. **Pays back…** listed the
    purchase first as "all"; picking it gave the refund General, and
    General spent went from 84.50 to 0.00.
  - Another sync changed nothing. Disconnect removed the Item. No bug was
    found.
  - Since then, a refund with no counterparty is proposed (never linked)
    when it has the refund signal and exactly one same-account purchase of
    its exact amount within 90 days, so this refund would now be proposed.
    Tests only; not rerun on Sandbox.
  - Screenshots are in `docs/pr-evidence/w2-2-refund-sandbox/`.

Not verified, or not done, for slice 2:

- **Waiting on the user's own institutions:**
  - Whether real refunds carry the same merchant as their purchase. Sandbox
    enriched some custom rows with a merchant ("Sand Box" for BISTRO and
    GROCER) on a later read and left others without one, so an automatic
    refund link was not seen outside fixtures.
  - Venmo mail from the user's own Gmail (W1.3 has no fetching yet).
- **Unverified on screen:**
  - An automatic refund link and its Unmatch with Sandbox data (fixture
    rows only, #60).
  - Held matches on reconciled, off-budget or split rows (tests only).
- **Not done in this slice:**
  - Reading the Venmo request that a payment settles (decision 4's request
    evidence); repayments are found by person and share.
  - Partial refunds of a split purchase stay held.
  - "Pays back…" can list a purchase already paid back in full; the server
    refuses the pick.

**W2.2 slice 3 status (2026-12-12): money between a bank or card and a
Venmo wallet is counted once, on fixture evidence and a Plaid Sandbox run
with invented Venmo mail. The user's own institutions are unverified.**
Plan: `plans/w2-2-wallets.md` (decisions 1–6 approved by the coordinator for
the user). A bank's Venmo debit links to the payment it funded, and a
cash-out links to its deposit. A card-funded payment, or one that did not
say how it was paid, is proposed as a funding match. Once linked, the
budget writes the wallet rows it owns (L022): the funding leg, the card's
fee, and an unstated payment.

Delivered (all merged to `main`):

| PR  | What it delivered                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------- |
| #64 | The plan and its six decisions                                                                                                  |
| #65 | Bank-funded payments and cash-outs linked once: Plaid's "not a transfer" no longer vetoes a Venmo-named debit; a 7-day window   |
| #66 | Funding matches on the server (card with a fee within 3% + 1¢, and unstated), always proposed, and the wallet rows a link owns  |
| #67 | The wallet rows written, updated and removed in the budget, with holds for reconciled, split, closed and user-deleted rows      |
| #68 | Funding matches in the review queue (Link, Not a match, Undo), the fee taken from the budget's charge, and two wallet-row fixes |

Acceptance evidence (fixtures, a local server, and one Plaid Sandbox run):

- **Fixture flows** (`financial/wallets.test.ts`, `financial-sync/wallet-rows.test.ts`):
  each kind below, plus late posting, weekly series, Plaid's category,
  amendments, Undo, and the holds.
- **Checks.** Typecheck, lint, and `yarn test --no-cache` 10/10 on each
  merge.
- **Plaid Sandbox run with invented Venmo mail (2026-12-12).**
  - Setup: a local server with the Sandbox keys, a throwaway account, and
    one Sandbox Item seeded by token exchange, as in #62, with Plaid's
    custom Sandbox user: a checking account and a card. The bank side had
    VENMO PAYMENT debits of 27.30 and 18.75, VENMO CASHOUT deposits of
    100.00 and 49.12, and a card charge VENMO of 41.20. Seven invented
    Venmo emails went through the Venmo source: 150.00 received, a payment
    from a bank account (27.30), one with no stated funding (18.75), one
    from a card (40.00), a standard cash-out (100.00, initiated and
    complete), and an instant cash-out (50.00, fee 0.88). Each amount was
    used once, so no case could take another's row.
  - The three accounts were mapped and synced. The bank-funded payment and
    both cash-outs were linked automatically; the card and unstated
    matches were proposed. Before the review, everything else was
    categorized (books and lamp General, groceries Food, the instant fee
    Bills, money received Income). The card's 41.20 and the bank's 18.75
    were left uncategorized: General −67.30, Food −63.20, Bills −0.88,
    Uncategorized −59.95, Venmo −40.00. The lamp counted twice.
  - **Link** on each proposal in the review queue wrote the wallet rows:
    the card's leg (+41.20) and fee (−1.20), and the unstated leg (+18.75)
    and payment (−18.75). Venmo went to 0.00, and General stayed at −67.30:
    the lamp counted once. The fee went to Bills and the lunch to Food.
  - Final: General −67.30, Food −81.95, Bills −2.08 (the instant
    cash-out's 0.88 and the card's 1.20), nothing uncategorized, and the
    Venmo account at 0.00: +150.00 received, the payments, their legs,
    both cash-outs and both fees.
  - Another sync changed nothing. Disconnect removed the Item. No bug was
    found.
  - Screenshots are in `docs/pr-evidence/w2-2-wallets-sandbox/`.

Not verified, or not done, for slice 3:

- **Waiting on the user's own institutions:**
  - How real banks and cards name and categorize Venmo debits, and how
    long they take to post. Sandbox renamed every VENMO row "Venmo" on
    read; the rules only need the word.
  - Whether real card fees stay within 3% + 1¢.
  - Venmo mail from the user's own Gmail (W1.3 has no fetching yet).
- **Not done in this slice:** PayPal, Venmo top-ups, Venmo CSV
  statements, and two sources' reports of one wallet payment.

**Owns:** provider-to-application mapping, canonical transactions/accounts,
provenance, reconciliation, and Actual ledger projection.

- **W2.1 — Common model:** define stable account/transaction identities, ownership,
  amounts, currencies, timestamps, pending/posted transitions, source revisions,
  and mappings from provider records to Actual accounts. Keep investment quantities
  and security data in their own models. Preserve raw source data for replay.
- **W2.2 — Correct movement of money:** reconcile bank transfers, card settlements,
  wallet funding/withdrawals, refunds, split purchases, and reimbursements. Record
  match evidence and support undo/manual correction. Cross-source matching must
  distinguish two observations of one payment from two independent payments.
- **W2.3 — Reliable history:** import/backfill previews, source replacement,
  deduplication, balance checks, replayable migrations, and discrepancy review.
  Planned (2026-12-12, approved by the coordinator): slice 1, a preview
  before history is written, which adopts rows the budget already has
  (`plans/w2-3-history.md`); then the W2 gate replay test, the held list in
  Review, source replacement, and reprocessing with balance history.
  Slices 1–3 are done (#72–#75, #71, #79–#82); slices 4 and 5 are not
  started. The acceptance record is below the gate.

**Slice 1 on Plaid Sandbox (2026-12-12, M4):** a throwaway server, one
Sandbox Item (checking, savings, card, and a fourth checking account), and
invented budget rows; evidence in `docs/pr-evidence/w2-3-acceptance/`.

- A first mapping over a file import, two same-amount rows, a hand split
  and a hand-entered row: the file row was kept, the chosen one adopted,
  the split and the hand row merged, the new rows added, no duplicates.
- A first mapping into an empty account wrote its Starting Balance and
  equals the bank (5,000.00). With every row of the user's own taken by a
  bank transaction, the checking account equals the bank (2,400.00).
- A row of the user's own left over keeps the account's own starting
  balance: the preview shows the bank's balance, the balance after import
  and the difference, and the account then held exactly that balance in
  each case (1,902.05; −170.00 and −245.00 on the card).
- A move leaves the rows already in the budget in the old account, and
  the preview says so; an earlier start date previews only the older rows;
  an account on Actual's own bank sync holds every overlap and is told to
  unlink first.
- Every sync after an import changed nothing.
- Not yet on a real budget or a real bank link.

**Slice 2 on Plaid Sandbox (2026-12-12, M3):** a throwaway server, one
Sandbox Item (`user_transactions_dynamic`) with its checking account mapped
into an empty budget account; evidence in
`docs/pr-evidence/w2-3-held-links/`.

- A pending row reconciled in the budget, then posted by the bank
  (`/transactions/refresh`), is listed as reconciled, the budget's version
  pending beside the bank's posted one.
- Bank Sync from the account warns "1 bank transaction was held back" with
  "Review", which opens the list; the balance check says one transaction
  in the account is held back, with "See why". At 1280 and 375, Normal and
  Late.
- Unreconciled and synced, the row posts, the list is empty, the section
  and the balance-check line are gone, and the next sync changes nothing.
- Not yet on a real budget or a real bank link.

**Done when:** fixtures covering a bank, card, Venmo, and PayPal can be imported
and replayed without duplicated spending; pending-to-posted updates and removals
work; balances reconcile or explain their differences. Financial calculations
have explicit currency/precision rules and exclude incomplete/unverified data.

**Gate on fixtures (2026-12-12, W2.3 slice 3):** `financial/gate.test.ts`
runs one invented month through the real Plaid store and adapter, the Venmo
mail source, and PayPal-shaped observations. PayPal uses the generic ingest,
since there is no PayPal source yet (W1.4). The month has pay, a card
payment, a refunded purchase, a pending purchase that posts and one the card
drops, and bank-, card- and PayPal-funded wallet payments with a fee, plus a
cash-out.

- Spending and income equal the true figures.
- Each bank account's opening, derived from Plaid's balance, is the true
  start of the month.
- Each wallet's rows add up to its true balance.
- Reading every source again, or in another order, changes nothing.
- Breaking the wallet, refund or pending-predecessor rule turns it red.

This is checked on the server's plan, which the budget applies; the budget's
side has its own tests (coordinator, transfers, refunds, wallet rows). It is
not yet run on the user's real sources.

**W2.3 acceptance record (2026-12-12, after #82): slices 1–3 done on
fixtures and Plaid Sandbox; slices 4 and 5 not started; nothing run on the
user's own institutions.** Against "Done when":

| Criterion                                                                 | Evidence                                                                                                                                                                  | Status                                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Bank, card, Venmo and PayPal fixtures replay without duplicated spending  | `financial/gate.test.ts` (#71); PayPal through the generic ingest                                                                                                         | Met on fixtures. No PayPal source (W1.4); Venmo mail not fetched (W1.3) |
| Pending-to-posted updates and removals work                               | Gate test (a pending purchase posts, one is dropped); coordinator tests; slice 2 on Sandbox (a pending row posted by the bank)                                            | Met on fixtures and Sandbox                                             |
| Balances reconcile or explain their differences                           | Balance check per account (W2.2 slice 1); held list in Review, linked from the sync warning and the balance check (slice 2); the preview's balance after import (slice 1) | Met for the current balance. No balance history (slice 5)               |
| Explicit currency/precision rules; incomplete or unverified data excluded | FINANCIAL_DATA: the explicit precision table (USD only), sub-cent balances rejected, precision loss refused; pending kept out of the balance check                        | Met for USD; other currencies are rejected, not converted               |

Imports and backfills are previewed before anything is written, and rows
the budget already has are adopted, not duplicated (slice 1). Rows the
sync will not change are listed with why and what ends the hold (slice 2).

Slice 4, source replacement, is done: a re-linked Item's account replaces
the old one in the budget, adopting its rows, with a preview, the write and
an exact undo (M2a #108, M2b #111). Replacing Actual's own bank sync is
**dropped**: Big Money is Plaid-only (owner's decision, 2026-12-14). An
account on Actual's own sync holds every overlap and is told to unlink
first.

Not done in W2.3:

- **Slice 5, reprocessing with balance history:** replaying stored source
  data after a rule change, and keeping each account's balance over time.
- Replayable migrations beyond replay of the stored observations.

Waiting on the owner (real institutions, real budget):

- A first mapping and import over the owner's real budget, with its
  existing file-imported and hand-entered rows.
- The held list and balance check on a real bank link, including whether
  `current` counts pending transactions (W2.2 slice 1's open question).

**Dependencies:** W1 source samples. W3, W4, W5, and W9 consume these contracts.

### W3. Categorization and Local AI

**Delivery evidence (2026-11-12):** the first CLI slice provides the review queue,
correction-based suggestions, optional local inference, approval/rejection/undo,
and journal recovery. See [CATEGORIZATION.md](CATEGORIZATION.md) for the interface,
validation commands, and remaining integration work.

**W3.1 status (2026-12-11): delivered, pending review.** The app's Review
screen lists uncategorized transactions with keyboard-first categorizing, bulk
edits, splits, accepting or dismissing correction suggestions, and undo, on
desktop and phone. It runs the CLI's engine, now shared through loot-core
(ARCHITECTURE_LEDGER L014), with feedback per signed-in person. Explicit choices
win over suggestions and are never overwritten. Evidence: loot-core engine and
service tests on a real budget database, screen tests, and a run on the demo
budget (recorded in the PR). Real-model accuracy testing, local-model
suggestions in the app, and shared or synced feedback remain open; W3 is not
fully complete.

**Owns:** category suggestions, merchant cleanup, deterministic rules, feedback,
and optional local inference.

- **W3.1 — Useful without AI:** inspect and extend Actual's existing category/rule
  features; add an uncategorized review queue, bulk editing, splits, and saved
  corrections. Explicit user decisions take precedence over provider guesses.
- **W3.2 — Optional local inference:** define a configurable local-model interface;
  use bounded inputs and structured, validated suggestions; record confidence,
  explanation, model/version, and provenance. Queue/retry when the model is off.
- **W3.3 — Learning and quality:** reuse approved examples, evaluate against a
  fixed fixture set, and support accepting/rejecting suggestions and undoing
  changes. Preserve decisions when transactions are refreshed.

**Done when:** rules and review work with the model stopped; suggestions cannot
silently override approved categories; malformed model output is rejected;
corrections survive sync/reimport; evaluation results and limitations are recorded.
Treat email/merchant text as untrusted input. Keep inference local by default;
cloud inference requires an explicit user choice. Models receive no credentials
and cannot initiate financial actions.

**Dependencies:** W2; W6 supplies ownership and privacy rules before sharing.

### W4. Subscriptions, Bills, and Recurring Activity

**Progress (2026-11-12):** discovery/review first slice implemented on
`codex/w4-recurring-discovery`: quarterly and annual candidates, merchant/account
matching fixes, supporting transaction counts/dates, persistent dismissal/restore,
and creation error handling. Ledger tests and browser acceptance cover these
behaviors. This is partial W4.1 and review groundwork for W4.2; variable bills
outside the existing amount tolerance, subscription classification, renewal/price
alerts, and recurring totals remain planned. The current input is Actual's ledger;
provider-to-ledger integration and cross-source transfer reconciliation remain W2.

**Owns:** recurring detection, confirmed subscriptions, bill schedules, and alerts.

- **W4.1 — Recurrence:** inspect Actual schedules and detect candidate merchants,
  frequency, amount ranges, annual/quarterly billing, and irregular recurring bills.
  Distinguish subscriptions from rent, utilities, income, and loan payments.
- **W4.2 — Review and tracking:** confirm/dismiss candidates, track renewal/next
  expected charge, changes in price, missing charges, and monthly/annual totals.

- **W4.3 — Automatic detection:** recurring payments are found without being
  asked for (the owner's goal, 2026-12-15). It only ever suggests; a schedule is
  created when the person confirms it. Decision L031.
  - **M1 — Detection runs by itself** (implemented 2026-12-15 on
    `claude/w4-automatic-detection`). Done when: a scan follows every bank sync
    or import that adds transactions, and otherwise runs about once a day; it
    never runs twice at once, holds up a sync, or fails one; Schedules shows how
    many suggestions wait, on the page and in the navigation; dismissed and
    already scheduled ones stay away on every device; transfers stay excluded;
    series that stopped are left out (the next payment is overdue by more than
    half a period plus 2 days, measured against the account's latest
    transaction, not today). By choice: dismissing hides that merchant in that account for any weekly-to-monthly
    rhythm, whatever the amount; regular shopping can be suggested, and is
    dismissed by hand; and
    a price change of more than 7.5% shows as a new suggestion until M3.
  - **M2 — Variable bills and changed names** (planned). Done when: a bill whose
    amount moves more than the 7.5% tolerance (utilities) is suggested with its
    amount range, and a merchant whose bank text changes stays one series, each
    with a fixture that M1 misses and no new false match in the M1 fixtures.
  - **M3 — What kind, and what changed** (planned). Done when: a confirmed
    series is marked subscription, bill, income or loan payment and can be
    corrected; a price change and a missed charge are each raised once, in the
    Review page and as an alert (W10.4), and only when the account's data is
    current. _Done so far (2026-12-15, `claude/w4-schedule-kind`):_ the kind can
    be set on every schedule and syncs; the app guesses only loan payments
    (L038). The Schedules page shows what is overdue, due and paid this month,
    as a list or on a calendar.
    A missed charge is told as an alert (2026-12-27, `bill.attention`, L073);
    raising it in the Review page, and price changes, are still planned.

**Done when:** a user can correct detections and see why a recurring series was
suggested; annual subscriptions work; duplicate sources and transfers do not
inflate totals; stale inputs produce qualified alerts. Automated cancellation
is a separate feature requiring its own integration and authorization.

**Dependencies:** W2 and W3. Available email evidence may enrich detections.

### W5. Portfolio Management

**Planning (2026-12-11):** the milestones below follow the plan the user
approved on 2026-12-08,
[W5 Portfolio Management: research and milestone plan](https://claude.ai/artifact/Wi9898c1ZeKpGxBR9GUoDH).
The doc holds the research, the calculations and precision rules, the screens,
the risks with fallbacks, and the open questions (Q1–Q14) with proposed
defaults. The W5.1 ingest model was built under W1.2 (#38, #39, #41, #43, #44; see W1)
except investment accounts as off-budget tracking accounts. W5.1 proper is
planned in `plans/w5-1-overview.md` (approved 2026-12-12) as three PRs: M1
valuation and the value check, M2 tracking-account rows, M3 the screens. Billing (decided
2026-12-11): Investments and Liabilities use `additional_consented_products`,
and investment activity calls are approved.

**Owns:** investment accounts, securities, holdings, activity, valuation, lots
and basis, allocation, performance analysis, and read-only planning proposals.

Each milestone ends in something the user can see and check, using an invented
fixture brokerage and Plaid Sandbox; none needs real data to be accepted. W5.1
starts alone. After it, W5.2 and W5.5 can run at once; after W5.2, W5.3 and
W5.4 can run at once. Sizes: S is about a week of agent work with review, M
two, L three or more.

- **W5.1 — Holdings snapshot and overview (L):** every investment account's
  holdings, cash and value, with as-of and source, reconciled to the broker's
  total. Built in two halves:
  - _Ingest (built under W1.2 in #38, #39, #41, #43 and #44, 2026-12-12,
    except the off-budget tracking accounts):_ securities, holding
    snapshots and activity in `SourceBatch`; exact quantity and price types;
    `financial/portfolio/` storage owned by the profile; a Plaid holdings
    adapter; investment accounts as off-budget tracking accounts; an activity
    row missing from the source becomes a review item, never a delete; an
    explicit backfill job (`plaid.activity-backfill`, W1.2 part 3b).
  - _Overview (W5.1 proper, after the ingest half):_ dated snapshot history and
    valuation; position-level basis and unrealized gain where reported; monthly
    valuation rows in the tracking account; the value reconciliation check;
    Portfolio overview and Account holdings screens with empty, stale, partial
    and unreconciled states.

  _Accepted when:_ the fixture reconciles within $0.01 per holding, re-reading
  a snapshot writes nothing, the tracking account's balance equals the snapshot
  total, and missing basis shows "unknown", not $0.

  **W5.1 status (2026-12-12): M1 built (valuation, value check, read API).**
  - _The fixture reconciles within $0.01 per holding:_ both fixture accounts
    are `reconciled` with a difference of 0.00, and a broker total 0.07 off
    six holdings is `unreconciled` with its difference
    (`portfolio/overview.test.ts`).
  - _Re-reading a snapshot writes nothing:_ an identical re-read writes no
    snapshot and adds no value-history point; a changed price adds one.
  - _Missing basis is unknown:_ the read model gives `costBasis: null` and
    `unrealizedGain: null`, counted in `unknownBasis`; an account or total
    with no known basis has a `null` gain, never $0 (review fix); shown on
    screen in M3.
  - _Tracking account balance equals the snapshot total:_ M2 built
    (`claude/w5-1-m2-tracking`): the plan's balance is the latest snapshot
    total, and the opening plus monthly rows add up to it
    (`portfolio/tracking.test.ts`); in a test budget the account's balance
    matches it with no difference, a reconciled month is held and listed,
    a deleted one stays deleted, and a re-read writes nothing
    (`financial-sync/valuations.test.ts`). Review fixes: a month that
    returns to the previous close, or leaves the history, is set back to 0;
    a month with an unpriced holding is held `value-incomplete` and the
    balance is unknown until the price arrives; transfers in and reconciled
    months are explained in the balance check; the server refuses an
    on-budget investment mapping too. The Plaid Sandbox run is not done
    yet (unverified, blocked on the owner).
  - _Portfolio overview screen (M3a, `claude/w5-1-m3a-overview`):_ `/portfolio`,
    on the desktop top bar and the phone More page. A Stat Strip of value,
    unrealized gain and cash per currency, then each account with its value,
    gain, as-of date and status in Source Health's words. Empty, unavailable,
    stale, partial, unreconciled and error states (the error keeps the last
    figures); an unknown value or gain reads "unknown", never $0
    (`PortfolioPage.test.tsx`). An e2e run loads the fixture brokerage on a
    server of its own (`portfolio.test.ts`). The Account holdings screen is
    M3b.
  - _Daily closing prices (2026-12-15, server only):_ one close per security
    and day, from the first refresh after that date; earlier days cannot be
    recovered.
  - _Holdings API (2026-12-15, server only):_ every position with its day
    change and an ID shared by one security at several brokers, and the value
    over time split into money added and the market
    (`portfolio/holdings.test.ts`). What is not known is `null`.
  - _Portfolio page with every holding (2026-12-15):_ `/portfolio` is now the
    owner's chosen layout: value, day change, gain and cash; the value over
    time against the money put in; each account; then every holding in one
    table to search, filter, group and sort (`holdingRows.test.ts`,
    `valueSplit.test.ts`, `PortfolioPage.test.tsx`, e2e `portfolio.test.ts`).
    No sector: no source sends one. The Accounts panel and Wealth's What it's
    made of link to each other.
  - _Account page (2026-12-15):_ `/portfolio/accounts/:id`: one account's
    figures, value over time, holdings, the check against the broker's total,
    how old each part is, and recent activity (`AccountPage.test.tsx`,
    `portfolio/holdings.test.ts`). Another person's account reads as not found.
  - _Holding page (2026-12-15):_ `/portfolio/holdings/:id`: one security at
    every account: figures, value against cost by day, where it is held, tax
    lots, and its activity (`HoldingPage.test.tsx`, `portfolio/holdings.test.ts`).
  - _Chart fixes and price chart (2026-12-20, `claude/portfolio-chart-fixes`):_
    a day with a holding unvalued is a gap, not a dip; days are New York
    dates; ranges count from today and an old last read says so; a lone known
    day is a dot; a chart with nothing known is a note. The holding page draws
    up to 400 stored closes as a price line above the table, also once sold
    (`valueSplit.test.ts`, `priceDays.test.ts`, `HoldingPage.test.tsx`,
    `valuation.test.ts`, `trading-days.test.ts`, `holding.test.ts`).

  _Depends on:_ W2.1; W6.1
  profiles own the records; W8.1 for the daily snapshot job (manual refresh
  until it is registered); W1.2 before relying on real Fidelity data.

- **W5.2 — Activity, imports and roll-forward (L):** a de-duplicated activity
  history from Plaid and broker CSV files, proven by quantity and cash
  roll-forward. Windowed activity reads with cancels and removed-at-source
  review; retry while Plaid history loads; CSV import with preview and
  duplicate detection; external flows in the ledger as rows W2.2 can match to
  bank transfers; the first portfolio Review Queue items. _Accepted when:_ an
  overlapping CSV adds no duplicates, fixture snapshots roll forward exactly,
  and a contribution appears as a transfer, never as income or a gain.
  _Depends on:_ W5.1; W2.2 (until then unmatched flows go to review); W1.2 CSV
  samples.
- **W5.3 — Lots, basis and gains (M):** per-lot basis with its source (broker
  lots, then derived FIFO, then the position total), realized and unrealized
  gain by term, income and fees by year, corporate actions as review items,
  user-entered basis. Wash sales are flagged only. _Accepted when:_ fixture
  sales match hand-computed gains to the cent and a confirmed 2-for-1 split
  keeps dates and total basis. _Depends on:_ W5.2.
  **Status (2026-12-20): first slice built (`claude/derived-cost-basis`):
  where a broker sends no cost, it is worked out from the account's trades,
  first in first out, only when they explain the shares held; otherwise the
  shares they explain are a partial cost and the rest unknown with a reason.
  Every cost carries its source (`broker`, `derived`, `partial`, `unknown`),
  and the screens mark it. A 2-for-1 split keeps each lot's date and the total
  cost (`derived-basis.test.ts`). Realized gain, terms, income and fees by
  year, corporate actions as review items and user-entered basis are not
  built ([FINANCIAL_DATA.md](FINANCIAL_DATA.md#cost-from-trades)).**
- **W5.4 — Performance and returns (M):** time-weighted and money-weighted
  returns that separate money added from money earned, from stored snapshots
  and statement month-ends; benchmarks only if a price source is chosen.
  _Accepted when:_ the plan's worked example gives 2.86% Modified Dietz, a
  contribution never raises the time-weighted return, and XIRR matches a
  spreadsheet to 4 decimals. _Depends on:_ W5.2; W8.1's daily snapshot job,
  since a missed market day is a gap in the value history.
- **W5.5 — Allocation, groups and targets (M):** asset class defaults with
  per-security overrides, portfolio groups, weights by class, account, group
  and security, targets with bands, and drift. _Accepted when:_ weights sum to
  100.00% and an override survives a re-sync. _Depends on:_ W5.1; W6.1 for
  who owns a group; chart colours, which DESIGN.md leaves undecided.
- **W5.6 — Options (S–M):** open contracts with side, strike, expiry and days
  left; exercise, assignment and expiry effects on lots. _Accepted when:_ a
  fixture assignment opens 100 shares at the strike with the premium in basis.
  _Depends on:_ W5.1 for display, W5.3 for lot effects; only if the user holds
  options.
- **W5.7 — Planning proposals (M):** a read-only rebalance proposal within
  bands, using new cash first, with its estimated realized gain by term, and
  what-if contribution scenarios. Never places orders or moves money.
  _Accepted when:_ on the fixture every class ends inside its band with the
  fewest trades and nothing is sent anywhere. _Depends on:_ W5.3 and W5.5.
- **W5.8 — Market data and lookup (M):** look up any US stock, ETF or mutual
  fund by ticker or name, get a quote, and keep its daily price history on the
  server, apart from what brokers report. Tiingo's free tier first; Alpha
  Vantage stands in for quotes and search only. Each profile saves its own
  keys; a nightly job appends new days for stored tickers and held securities.
  _Accepted when:_ against fixture responses, a first history request backfills
  once and later ones fetch only days after the last stored one, the limits
  refuse before the provider would, and a 429 waits as long as it said.
  **Status (2026-12-20): server, loot-core handlers and the key setting built
  (`claude/market-data-tiingo`, L065, [MARKET_DATA.md](MARKET_DATA.md)); the
  search screen, the security page and watchlists come next. A live Tiingo call
  is not yet verified.** **Status (2026-12-20): history is queryable
  (`claude/market-history-query`, L066): days, weeks or months between any two
  days, missing days and figures from stored bars, `actual market history` and
  `actual market search`, and Claude's `market_history` and `market_search`
  with a read-only key. Holdings are backfilled when a key is saved, at start
  and nightly, within the free limits.** **Status (2026-12-22): a holding's
  page draws its price from market data, over 1M to Max, price or total
  return, with its trades and average cost, and its value back as far as its
  trades are read (`claude/cost-and-live-charts`). The portfolio page's value
  is still only the days read.** **Status (2026-12-23): look up any ticker from
  the portfolio page or app search, held or not, and open its own page (price,
  day change, chart, a year's figures, "You hold this"); price charts of stocks
  and ETFs have 1D and 5D from Tiingo's IEX feed, kept in memory, with a clear
  note when the key's plan has no intraday prices
  (`claude/stock-search-intraday`, L069). Whether the free plan answers
  intraday is not verified; watchlists come next.** **Status (2026-12-24):
  watchlists at `/portfolio/watchlists`: named lists, each a sortable table
  of ticker, price, day change, distance to a target price, whether it is
  held and a note, sealed and owned by the profile, with a star on a
  security's page and a phone layout (`claude/watchlists`, L070,
  [FINANCIAL_DATA.md](FINANCIAL_DATA.md#watchlists)). Targets are stored for
  price alerts, which are not built.** **Status (2026-12-24): a trade log at
  `/portfolio/orders`: orders placed at Fidelity, logged by hand (account,
  ticker, side, shares or dollars, order type and prices, time in force, the
  broker's order number, rationale and notes), sealed and owned by the
  profile, with "Plan order" on watchlist rows and a security's page, that
  page's own orders, "likely expired" worked out on read and a phone layout
  (`claude/trade-log`, L071,
  [FINANCIAL_DATA.md](FINANCIAL_DATA.md#trade-log)). Big Money never places
  an order. Marking orders filled from Plaid's buys and sells is next.** _Depends on:_ W6.1 for keys per
  profile; W8.1 jobs.

**Done when:** a supplied brokerage snapshot reconciles to the application;
contributions are not reported as gains; corporate actions and missing price/cost
basis histories are handled or explicitly flagged. Price history, tax lots, and
security-reference data need validated coverage and licensing, beyond merely
having a Plaid connection.

**Dependencies:** W1.2 Fidelity coverage, W2; W6.1 profile ownership; W8.1
scheduled refresh.

### W6. Profiles, Ownership, and Sharing

**Owns:** user identity, independent financial profiles, membership, permission
checks, credential ownership, and selectively shared views.

- **W6.1 — Personal foundation:** distinguish the signed-in person, financial
  profile/household, budget, account, and portfolio group. Attach every connector,
  record, rule, model input, recurring series, and saved view to its owner/scope.
- **W6.2 — Additional users:** define invitation/login/recovery, profile switching,
  isolated credentials/data, and explicit sharing roles. Test server routes,
  queries, jobs, exports, caches, and AI context for cross-profile access.

- **W6.1a — User accounts (in progress, 2026-12-07):** sign-up and log-in per person
  on one locally hosted server, with no server-choice step. Budgets, Plaid Items and
  financial records belong to the signed-in user, admin access to other users' data
  is removed, and passwords are reset by a server command. See
  [USER_ACCOUNTS.md](USER_ACCOUNTS.md) for decisions, milestones and limits.
- **W6.1b — Financial profiles (built, 2026-12-09):** a profile owns bank
  connections and financial records; each person has a personal profile; each
  budget keeps its own links, so one account can feed several budgets; Actual's
  other connectors keep sealed secrets per profile, set up by each person in the
  app; CLI categorization feedback is kept per person. See
  [PROFILES.md](PROFILES.md).
- **W6.2 — Sharing and roles (deferred, 2026-12-09):** the user decided not to
  build sharing or roles now: "just leave the possibility open to share and
  keep users separate". Profiles and `profile_members` already allow a shared
  profile later; each person stays in their own. See
  [the W6.2 plan](../../plans/w6-2-sharing.md).

**Done when:** two test users can use independent profiles with no data/credential
leakage, and intentional sharing follows documented permissions. A display-name
selector is not sufficient. Audit inherited Actual administrator access before
claiming isolation between mutually untrusted users; choose the deployment
isolation model before offering a hosted multi-customer service.

**Dependencies:** scope/ownership decisions precede further persistent models;
full multi-user onboarding can follow the personal-use release.

### W7. Visual Redesign and Product Experience

**Owns:** our design direction, navigation, components, responsive layouts, and
cohesive user journeys across all workstreams.

- **W7.1 — Design foundation:** inspect current screens, define primary journeys,
  information architecture, design tokens, typography, and accessible components.
  _Progress (2026-11-14):_ visual direction, color tokens for Normal and Late
  modes, and typography are decided and recorded in [DESIGN.md](../../DESIGN.md);
  mockups are in [design/rebrand-explorations/](../../design/rebrand-explorations/README.md).
  _Progress (2026-12-06):_ the Night Shift theme (Normal and Late), its
  typography (Figtree since 2026-12-15), desktop top navigation, and the phone tab bar are implemented
  (restyle `9a4417ea2`). Journeys, information architecture, a new app
  icon, and the Review Queue component remain open. Source Health is built
  for bank connections on Bank Sync (W1.1 PR 2); other sources and the phone
  alert above the review queue remain.
- **W7.2 — Complete workflows:** redesign account connection/health, transaction
  review, subscriptions, portfolio overview, and profiles as vertical slices.
  Include loading, empty, partial-data, offline, and error states.

**Done when:** implemented workflows are inspected in the current rendered app
using separate fixture/demo data, keyboard and responsive behavior work, and
financial values/status remain legible and traceable. Use the applicable design
skill. Preserve existing financial behavior while changing presentation.

**Dependencies:** design exploration can begin immediately; implementation follows
stable contracts and working feature slices from the relevant workstream.

### W8. Local Operations, Security, and Recovery

**Progress (2026-12-08):** W8.1's job framework is implemented in
`packages/sync-server/src/jobs/` (see [JOBS.md](JOBS.md)): persisted jobs and
schedules in SQLite, leases so two workers never claim one job, one live job
per key, retries with backoff and a cap, interval and cron schedules, timeouts, cancellation, clean
shutdown, owner scoping, and a `/health` summary. Tests cover restart recovery,
two processes racing, retry/backoff, and owner scoping. A real job running
through it (W1's connector refresh), pruning, and the rest of
W8 (startup docs, schema/version tracking, W8.2) remain open.

**Progress (2026-12-12):** W8.2 M1 (backup and restore from the command
line, with an automated restore drill) is implemented in
`packages/sync-server/src/backups/`; see [BACKUP.md](BACKUP.md) and
`plans/w8-2-backup.md`. M2 adds scheduled backups (`backups.run`, daily by
default), 7/4/12 retention, a backup before every upgrade's migrations, a
`/health` status and a `backup.attention` alert for the server owner. An off-site target (M3), and export, deletion and vault
key rotation (W8.3) remain open.

**Owns:** dependable startup, scheduled jobs, backups, credential lifecycle, upgrades,
observability, and personal-data handling.

- **W8.1 — Dependable local runtime:** documented startup/shutdown, persistent job
  execution without an open browser, locking/retries, health checks, schema/version
  tracking, and actionable failures without secret-bearing logs.
- **W8.2 — Recovery and lifecycle:** tested backup/restore of financial storage plus
  separately protected keys; credential revocation/rotation, data export/deletion,
  retention, and upgrade/rollback procedures. Use separate test and personal data.

- **W8.4 — Diagnostics:** "X isn't working" is answered from a log that holds
  nothing private. Plan: `plans/w8-4-diagnostics.md`. Milestone 1, the server's
  log ([LOGS.md](LOGS.md)), is implemented; the log filter and rotation, the
  app's own errors and a Diagnostics section in Settings are not.

**Done when:** a fresh local setup and restore exercise work, jobs recover after
restart, duplicate workers do not duplicate imports, and deleting/disconnecting
an integration accounts for both local records and provider access/billing.

**Dependencies:** begins alongside W1/W2; required before relying on real data.

### W9. Cash Flow, Debt, Goals, and Unified Reporting

**Status:** proposed follow-on scope, pending prioritization by the user.

**Owns:** a coherent personal financial picture beyond individual accounts.

- **W9.1 — Financial overview:** reuse/extend Actual reports for net worth,
  income/spending, upcoming obligations, card/loan balances and due dates, and
  cash-flow projections with visible data freshness and forecast assumptions.
  **Progress (2026-12-15):** the Wealth home page (`/wealth`) shows net worth,
  its history from the ledger, every account by class with its freshness, and
  the month's budget; `/wealth/made-of` shows what it is made of over time, and
  `/budget` shows spending by group over time. `/wealth/moved` explains a month's
  change. Since 2026-12-17 `/budget` opens on the month as a line, with the bills
  still due (`plans/budget-month-line.md`). Not built: projections past the month. The past balance
  of a connected loan is unknown until daily balances are read here.
  **Reports is hidden (2026-12-15, owner's decision)** until the owner picks one
  of three new designs: no menu offers it, its code and saved reports are kept,
  and `/reports` still opens. `areReportsShown.ts` brings it back.
- **W9.2 — Planning:** savings goals, debt-paydown scenarios, expected income,
  reimbursement follow-up, and an actionable review inbox.
- **W9.3 — Budget from past spending:** one suggested amount per category from
  the person's own months, each with its reason, put in the budget only once
  confirmed (`plans/w9-3-suggested-budget.md`).
  **Progress (2026-12-17):** `/budget/suggest`, opened from "Fill the month",
  suggests an amount per category and applies them as one change. A category opens
  to its months, how steady it is, and the purchases that put a month out of
  line, each to leave out or count. Figures of other households are left out by
  the owner's decision.
  **Next (2026-12-19):** setup from 12 months, with one-offs and money moved
  to investments kept outside the month and tallied (L064,
  `plans/w9-3-budget-setup.md`).
  **Progress (2026-12-21):** setup, the tally and the readers are built
  (#209–#213). After setup, Needs you asks about a new payment that looks like
  a one-off or money moved, and "Fill the month" remembers what was counted.

**Done when:** reports reconcile to underlying transactions/holdings without
counting wallet transfers or brokerage cash twice, and distinguish historical
facts from forecasts. Unavailable data is shown as unknown rather than zero.

**Dependencies:** W2/W4/W5; prioritize after the first personal-use workflow.

### W10. Alerts and Notifications

**Progress (2026-12-12):** planned in `plans/alerts.md` (approved by the
coordinator). Milestone 1 is on main (#83): the alert model and storage,
evaluation as background jobs, the `connection.attention` source, the inbox
routes and loot-core handlers (see [ALERTS.md](ALERTS.md)). Milestone 2, the
inbox screen at `/inbox` with an unread count in the navigation, is on main
(#88). Milestone 4 (large transactions, low balances, the daily summary and
their settings) is planned in four PRs in `plans/alerts.md`. Phone delivery
(M3) is implemented through Bark, end-to-end encrypted, with quiet hours,
a delivery log and a lock-screen choice (L029).

**Owns:** alert sources, the alert model and inbox, per-person preferences,
delivery channels and their log. Other workstreams raise their alerts
through it (W4's bills and renewals) rather than building their own.

- **W10.1 — Framework and inbox:** the model, storage, evaluation jobs, the
  in-app inbox, and the first server-side source (a connection needs the
  person).
- **W10.2 — Phone delivery:** Bark (the owner's choice), end-to-end
  encrypted; a lock-screen content policy, the delivery log with retries,
  and quiet hours. Implemented (M3); Web Push stays an option for later.
- **W10.3 — Preferences and more sources:** large transactions, low
  balances, a daily summary, per-type settings, and an optional generic
  webhook channel. Large transactions (M4.1), and settings with low
  balances (M4.2), are implemented on the server; the settings screen and
  the daily summary are next.
- **W10.4 — Budget-side sources:** overspent categories and held-back bank
  changes, which only the app can compute from the budget, and W4.2's bills.
  Categories and the month close to their budget or over it are implemented
  (2026-12-17, `plans/budget-alerts.md`, L058), told while an app is open
  somewhere. Bills the account looks too low for, or that are overdue, are told
  the same way (2026-12-27, L073); bills that will just be paid are not.
  Held-back changes that wait for the person are told too, as one alert for a
  budget (2026-12-31, L074).

**Done when:** an alert is raised once per condition and resolves when the
condition ends; each member of a profile sees its alerts with their own read
state; the phone receives only what the person allowed on the lock screen;
deliveries retry and are logged without financial details; and turning alerts
on never floods the inbox with history.

**Dependencies:** W8.1 jobs, W6.1 profiles and W1.1 connection health (all
implemented). W10.2 needs the server reachable from the phone over HTTPS with
a certificate the phone trusts. W10.4 follows W4.2.

### W11. One Layer for AI Models

**Progress (2026-12-15):** planned in `plans/w11-model-layer.md`, approved by
the owner. Milestone 1 is implemented: the server module, Gemini and local
adapters, the settings and a connection test ([INFERENCE.md](INFERENCE.md),
L035). Milestone 2 is implemented: category suggestions in Review, with the
owner's consent for Gemini's free tier (L036). A call to the real Gemini API,
and how often any model is right, are unverified.

**Owns:** how any feature asks a model: tasks, providers, what each may see,
limits and the usage record. W3 and W4 own what is done with the answers.

- **W11.1 — The layer and a connection test:** implemented.
- **W11.2 — Category suggestions in Review:** implemented. The accuracy report
  on invented transactions is written; the owner still has to run it and choose
  the default model from it.
- **W11.3 — Recurring payments and merchant names**, feeding W4.
- **W11.4 — The CLI on the same tasks.**

**Done when:** everything works with AI off, which is the default; no data
reaches a provider its class does not allow; and no suggestion is applied
without the owner accepting it, or pressing Categorize (L040).

**Dependencies:** W6.1 profiles (implemented). W11.2 follows W3.1.

## Delivery Gates and Sequencing

| Gate                           | Required outcome                                                                                                            | Workstreams                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| G1 — Trustworthy personal core | One bank/card works end to end, correct ledger/reconciliation, manual review, recoverable local storage                     | W1.1, W2.1–2.2, W3.1, W8.1–8.2                |
| G2 — Complete personal picture | Fidelity, Venmo/Gmail, and PayPal coverage validated; portfolio overview; recurring tracking; coherent redesigned workflows | W1.2–1.4, W2.3, W4, W5.1–5.2, W7              |
| G3 — Assisted insight          | Optional local AI with evaluated corrections, allocation/performance analysis, selected planning reports                    | W3.2–3.3, W5.3–5.7, prioritized W9            |
| G4 — Safe sharing              | Additional-user onboarding and verified isolation/sharing across connectors, jobs, AI, exports, and views                   | W6.2 and a cross-workstream permissions audit |

Make W6.1 ownership decisions during G1. W7 design discovery can run alongside
G1; avoid blocking the data contracts on the full redesign. Gates are proposed
ordering, not fixed dates or blanket authorization to implement every workstream.

## Agent Handoff

When assigned implementation work:

1. Identify its workstream/milestone and inspect the current code and referenced
   setup docs. Report any discrepancy between this baseline and the implementation.
2. Establish the relevant input/output and ownership contracts before changing
   shared models. Keep source collection in W1 and ledger semantics in W2.
3. Implement the assigned slice and its acceptance criteria. Record prerequisite
   blockers and coverage gaps explicitly; maintain working behavior when optional
   providers or local inference are unavailable.
4. Run checks appropriate to the change; inspect rendered UI for interface work.
   Update milestone evidence in this document when the completion criteria pass.
5. Follow the user's publication instructions and repository commit rules. Preserve
   unrelated work and concurrent branches. Keep credentials and personal data local.

Workstream descriptions do not authorize agent spawning, account connections,
scraping personal sessions, or financial transactions. Follow the user's assigned
scope and the tools' authorization requirements for those actions.

## Connector Evidence and Open Questions

Checked against primary documentation on 2026-11-12; validate again before
implementation or making a coverage promise.

- Fidelity: [Plaid Investments](https://plaid.com/docs/investments/) and
  [Plaid's Fidelity access update](https://plaid.com/blog/product-updates-august-2026/)
  describe access requirements. Validate the user's plan/approval and account types.
- Venmo: [official transaction-history help](https://help.venmo.com/cs/articles/transaction-history-vhel281)
  documents CSV statements. Gmail-based coverage and authenticated scraping remain
  untested; email availability is not proof of complete financial history.
- PayPal: [Transaction Search](https://developer.paypal.com/api/transaction-search/v1)
  documents reporting endpoints, but live credentials need a Business account
  (researched 2026-12-12). A personal account can use Plaid (unconfirmed for
  this user) and the manual Activity Download CSV. See
  `plans/w1-4-paypal.md`.
- Plaid: [product initialization](https://plaid.com/docs/link/initializing-products/)
  affects institution eligibility, consent, and billing. Enable products deliberately.
- Portfolio scope: confirm the desired allocation/performance features before G3;
  trade execution, automated transfers, and authoritative tax reporting are unscoped.
- Profiles: answered 2026-12-09: independent users now, sharing kept possible
  and deferred (W6.2).
