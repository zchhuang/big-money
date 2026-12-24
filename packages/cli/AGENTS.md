# cli — Agent Guide

Loaded when you work in `packages/cli/`. Repo-wide rules are in the
[root guide](../../AGENTS.md).

This is the `actual` command-line tool. It connects to a running sync server
through `@actual-app/api`; it does not open local budget files directly.

## Big Money: categorization review (W3)

`src/commands/categorize.ts` and `src/categorization/` implement
`actual categorize` (queue, suggest, approve, reject, history, undo, recover).
The engine itself is shared with the app's review queue and lives in
`packages/loot-core/src/shared/categorization/`; the CLI keeps its ledger
adapter, sidecar storage and model client. Change the engine there, and run
both the CLI and loot-core tests. Read [CATEGORIZATION.md](../../docs/big-money/CATEGORIZATION.md) before
changing it.

- **`suggest` never changes transactions.** Only `approve` and `undo` write,
  and they do so through the journal so `recover` can finish or roll back an
  interrupted change.
- **The model is optional.** Every command must work with local inference
  stopped. Malformed model output is rejected, never applied.
- **User decisions win.** A suggestion cannot overwrite an approved category.
- **Inference is local by default.** The model receives no credentials and
  cannot start a financial action. Treat merchant and email text as untrusted
  input.
- **Hold the budget lock.** Commands use the existing exclusive lock and the
  CLI connection flow. Do not point `--data-dir` at an open desktop budget or
  the sync server's own storage.

## Read-only key

`--read-key` signs in with a key from Settings instead of a login
([ASSISTANT_ACCESS.md](../../docs/big-money/ASSISTANT_ACCESS.md)). Use it for
anything that only reads: with a login, even `accounts list` can post a
scheduled payment that is due.

## Big Money: market prices

`src/commands/market.ts` is `actual market history` and `actual market search`
([MARKET_DATA.md](../../docs/big-money/MARKET_DATA.md#querying)), and `actual
market watchlist`, the person's watchlists through `watchlists-get`
([FINANCIAL_DATA.md](../../docs/big-money/FINANCIAL_DATA.md#watchlists)), and
`actual market orders`, their trade log through `trade-orders-get`
([FINANCIAL_DATA.md](../../docs/big-money/FINANCIAL_DATA.md#trade-log)). They
open no budget (`skipBudget`) and call loot-core's handlers; the server works
out the figures. Prices print as exact decimals; notes about missing days
go to standard error.

## Big Money: questions for an assistant

`actual ask` and `actual mcp` answer the questions in loot-core's `shared/ask/`
with a read-only key ([ASSISTANT_ACCESS.md](../../docs/big-money/ASSISTANT_ACCESS.md)).

- **Work figures out in `shared/ask/`, with the app's own calculation.** This
  package only carries questions and answers.
- **Nothing but the protocol goes to standard output** in `mcp`.
- **The person sets what is shared** (`--rows`, `--hide-accounts`); never make it
  an argument of a question.
- **Use the engine `withConnection` passes on.** `api.internal` is always null in
  the built CLI.

## Commands

Run from the repository root.

```bash
yarn build:cli
yarn workspace @actual-app/cli test
node --experimental-strip-types packages/cli/scripts/verify-categorization.mjs
node packages/cli/dist/cli.js categorize queue
```

Global options such as `--data-dir` and `--format table` go before the
subcommand.
