# sync-server — Agent Guide

Loaded when you work in `packages/sync-server/`. Repo-wide rules are in the
[root guide](../../AGENTS.md).

This package is Actual's Express sync server plus Big Money's server-side
financial modules. It is mid-migration from JavaScript to TypeScript: write new
files in strict TypeScript and leave existing `.js` files alone unless the task
is to convert them.

## Big Money modules

| Path                | Responsibility                                                                                                                                                                                                                                                             | Read before changing                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/plaid/`        | Plaid connection lifecycle, provider requests, encrypted provider records, signed webhook intake                                                                                                                                                                           | [PLAID.md](../../docs/big-money/PLAID.md)                                                |
| `src/financial/`    | Connector-neutral accounts and transaction observations, durable ingestion, pure Actual ledger projection; `portfolio/` holds securities, holdings and investment activity                                                                                                 | [FINANCIAL_DATA.md](../../docs/big-money/FINANCIAL_DATA.md)                              |
| `src/equity/`       | Private-company stock entered by hand: companies, grants, vesting, sealed grant documents; a `SourceBatch` of the `manual-equity` provider, refreshed when a profile's financial store opens                                                                               | [FINANCIAL_DATA.md](../../docs/big-money/FINANCIAL_DATA.md#equity-entered-by-hand), L061 |
| `src/jobs/`         | Background jobs: persisted queue, leases, retries, schedules, owner scoping, `/health` summary                                                                                                                                                                             | [JOBS.md](../../docs/big-money/JOBS.md)                                                  |
| `src/connectors/`   | Provider-neutral connector contract and the `connectors.refresh` job; no provider knowledge                                                                                                                                                                                | [Architecture ledger L009](../../docs/big-money/ARCHITECTURE_LEDGER.md)                  |
| `src/venmo/`        | Venmo from email: a pure parser of decoded Venmo emails and a `SourceAdapter` for one wallet; no Gmail access                                                                                                                                                              | [VENMO.md](../../docs/big-money/VENMO.md)                                                |
| `src/gmail/`        | Gmail message decoding: a pure decoder of `format=full` message resources (headers, charsets, HTML to text) and Gmail's own DKIM verdict; no mailbox access, no sender knowledge                                                                                           | [GMAIL.md](../../docs/big-money/GMAIL.md)                                                |
| `src/profiles/`     | Financial profiles and membership: who owns bank data, which budgets a profile holds                                                                                                                                                                                       | [PROFILES.md](../../docs/big-money/PROFILES.md)                                          |
| `src/alerts/`       | Alerts (W10): sources evaluated as jobs, a profile's alerts and each member's read state, the `/alerts` inbox routes; reads other modules only through their own functions                                                                                                 | [ALERTS.md](../../docs/big-money/ALERTS.md)                                              |
| `src/backups/`      | Whole-server backups: online SQLite snapshot, age-encrypted archive to public keys, local folder target, verified restore, scheduled job with 7/4/12 retention, data-folder lock, optional S3 off-site mirror, on by default with an owner-only `/backups` settings router | [BACKUP.md](../../docs/big-money/BACKUP.md)                                              |
| `src/inference/`    | The model layer (W11): named AI tasks, the data-class policy, Gemini and OpenAI-compatible adapters, a profile's AI settings, the daily cap and usage                                                                                                                      | [INFERENCE.md](../../docs/big-money/INFERENCE.md)                                        |
| `src/market-data/`  | Public market data (W5.8): Tiingo and Alpha Vantage adapters, search, quotes and daily history kept once per server (not per profile, no lookup log), limits per key, keys sealed per profile, the nightly `market-data.refresh` job                                       | [MARKET_DATA.md](../../docs/big-money/MARKET_DATA.md), L065                              |
| `src/watchlists/`   | Watchlists (W5): a profile's named lists of tickers with a note and a target price, sealed; prices and "held" are read by the app, never stored here                                                                                                                       | [FINANCIAL_DATA.md](../../docs/big-money/FINANCIAL_DATA.md#watchlists), L070             |
| `src/trade-orders/` | The trade log (W5): orders a profile placed at its broker, logged by hand, sealed whole; "likely expired" is worked out on read, fills come later from activity; never places an order                                                                                     | [FINANCIAL_DATA.md](../../docs/big-money/FINANCIAL_DATA.md#trade-log), L071              |
| `src/logging/`      | The server's log: every event and field it may hold, request IDs, safe descriptions of errors                                                                                                                                                                              | [LOGS.md](../../docs/big-money/LOGS.md)                                                  |
| `src/read-keys/`    | Read-only keys for assistants: one list of the routes a key opens, refused everywhere else                                                                                                                                                                                 | [ASSISTANT_ACCESS.md](../../docs/big-money/ASSISTANT_ACCESS.md)                          |
| `migrations/`       | Schema for these modules, in Actual's server account database                                                                                                                                                                                                              | [Architecture ledger](../../docs/big-money/ARCHITECTURE_LEDGER.md)                       |

These modules follow the
[Module Responsibilities](../../AGENTS.md#module-responsibilities) layering:
transport → service → repository, with models and pure calculations free of
HTTP and storage.

## Rules that are easy to break

- **Source collection belongs to Plaid (W1); ledger semantics belong to
  `financial/` (W2).** Connectors normalize into the financial model. They do
  not write Actual transactions directly.
- **A new source is a `SourceAdapter` beside its connector**, run through
  `runSourceIngestion`. Adapters only normalize, and provider normalization
  stays with the connector (`plaid/normalize.ts`); `financial/` has no provider
  knowledge.
- **Scope every query to its financial profile.** Plaid and financial data
  belong to a profile, not a person or a budget; a budget holds only links
  ([PROFILES.md](../../docs/big-money/PROFILES.md)). Construct
  `createFinancialStore(database, vault, profileId)` with `res.locals.profileId`,
  or in a job or webhook with the profile of the stored connection. Never
  accept an unchecked profile or file ID, and never query by an Item or record
  ID alone.
- **No admin bypass.** A budget file is reachable by its owner (or an inherited
  `user_access` row), whatever the role. Accounts live in `src/auth/`; do not
  revive the shared server password, `/admin` or `/openid`.
- **Money is exact.** Use integer minor units with explicit currency and scale
  via `financial/money.ts`. No floating-point arithmetic on amounts.
- **Projection stays pure.** `financial/projection.ts` has no SQL, network
  calls, or side effects. It marks pending records and excludes unverified,
  unmapped, and incompatible ones.
- **Secrets stay sealed.** Provider tokens and financial payloads go through
  the vault. Do not log them, and do not put credentials, tokens, or real
  financial data in tests, fixtures, or docs.
- **Log through `logging/`, never `console.*`.** A line is an event in
  `logging/events.ts`, and each field has a check. No field takes free text, a
  name, an amount or a provider's message. A `catch` that answers 500 calls
  `logUnexpected`.
- **No new HTTP route without a real caller.** Each `/financial` route ships
  with the loot-core handler that calls it.
- **Routers use the shared middleware** (`#util/middlewares`):
  `validateSessionMiddleware`, then `requireProfileMiddleware`
  (`res.locals.profileId`). Routes that act on one budget add
  `requireActiveFileMiddleware` (`res.locals.fileId`) and
  `requireProfileBudgetMiddleware`. `/plaid` needs no budget. Do not
  re-implement these checks.
- **Connector secrets belong to a profile.** `secretsService` reads
  `profile_secrets` for the profile it is given or the request's scope
  (`#profiles/request-scope`), and refuses without one. Never fall back to a
  server-wide secret.
- **A read-only key opens listed routes only** (`READ_KEY_ROUTES`). List a
  route only if it changes nothing and a reader calls it.
- **Background work is a registered job.** Use `registerJob` (`src/jobs/`),
  not a `setInterval` or a queue of your own. Handlers are idempotent, scope
  stores to `ctx.owner`, honor `ctx.signal`, and throw `PermanentJobError` or
  `RetryableJobError` with a code; other errors are stored without their text.
- **Models are asked only through `inference/`.** Call a named task; never call
  a provider or import an adapter. Every task declares its data class, and every
  caller handles `none`. What a task says about a bank transaction is read from
  the server's record, never from the request.
- **Plaid is opt-in.** The server must start and behave as stock Actual when
  `PLAID_ENABLED` is unset, except that connector secrets (market data keys)
  are stored only with `PLAID_ENCRYPTION_KEY` set (PROFILES.md). Actual's own
  bank-sync connectors (GoCardless, SimpleFIN and the rest) were removed.

## Commands

Run from the repository root.

```bash
yarn workspace @actual-app/sync-server test
yarn workspace @actual-app/sync-server typecheck
yarn workspace @actual-app/sync-server plaid:check   # needs Sandbox keys in .env.plaid
bash bin/setup-plaid-sandbox.sh                      # guided Sandbox key setup
```

Vitest globals are defined explicitly in this package's config. Keep
integration tests on real SQLite storage rather than mocks.

## When you change a boundary

Storage ownership, a shared contract, or a trust boundary changed? Update
[ARCHITECTURE_LEDGER.md](../../docs/big-money/ARCHITECTURE_LEDGER.md) and the
affected contract doc in the same task.
