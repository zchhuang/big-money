# Market Data

Big Money can look up any US stock, ETF or mutual fund by ticker or name, get
its latest price, and keep its daily price history on the server (W5.8,
architecture ledger L065). It lives in `packages/sync-server/src/market-data/`.
The search screen, the security page and watchlists are later work; this is the
server, its loot-core handlers and the key setting.

## What it does

- **Search** finds US stocks, ETFs and mutual funds whose ticker or name
  matches. Other kinds (crypto, foreign listings) are left out.
- **Quotes** give the latest price and the previous close of up to 50 tickers.
  A quote is kept for two minutes while US markets are open (9:30 to 16:00 New
  York time on a trading day) and an hour otherwise. A ticker no provider can
  price now gets its last stored quote, or its last stored daily close
  (`source: 'close'`).
- **History** gives the daily bars of one ticker over `1m`, `3m`, `6m`, `ytd`,
  `1y`, `5y` or `max`: open, high, low, close, the close adjusted for splits and
  dividends, and volume. The first request reads the whole history the
  provider has; later ones read only the days after the last stored one. A day
  is asked for once its close should be published (18:00 New York time); a
  missing day is asked again at most every six hours. When a split or dividend
  arrives among new days, the whole history is read again, since every adjusted
  close before it changes. When the provider cannot be asked (a limit, an
  outage) and bars are stored, those are sent with `stale: true`.
- **Nightly refresh.** The `market-data.refresh` job runs at 01:30 New York time
  for each profile with a Tiingo key. It brings up to date every ticker with
  stored history and every security the profile holds, matched by ticker and
  type (a ticker stored as another kind of security is skipped). Tickers that
  are current cost no request. At a limit it stops and retries when the limit
  allows; what it stored stays.

Prices are exact decimals, read from the decimal the provider printed and
stored as text, never as floating point. Provider bars are a source of their
own: they never replace the closes a broker reports through Plaid.

## Providers

| Provider      | Used for                                     | Free tier (as of 2026-12)                             |
| ------------- | -------------------------------------------- | ----------------------------------------------------- |
| Tiingo        | Search, quotes, daily history                | 50 requests an hour, 1,000 a day, 500 tickers a month |
| Alpha Vantage | Search and quotes, when Tiingo cannot answer | 25 requests a day                                     |

Tiingo endpoints: `/tiingo/utilities/search?query=`, `/iex/?tickers=`,
`/tiingo/daily/<ticker>` (first and last day) and
`/tiingo/daily/<ticker>/prices?startDate=&endDate=`, with the key in an
`Authorization: Token <key>` header. Alpha Vantage: `SYMBOL_SEARCH` and
`GLOBAL_QUOTE`; its API takes the key only in the address, so no address is
ever logged. Mutual funds have no IEX quote; their price is the last daily
close.

## Limits

The server keeps each profile's key under the free tier, so the provider never
has to refuse: Tiingo 50 an hour, 1,000 a day and 500 different tickers a
month; Alpha Vantage 5 a minute and 25 a day. A request over a limit is refused
before anything is sent (`market-data-rate-limited`, HTTP 429 with
`Retry-After`). A provider's own 429 pauses that key for as long as it said, or
an hour. The hourly and daily counts live in memory and start full after a
restart; the monthly ticker count starts from the tickers the server asked
about this month. Requests for the same thing at the same time share one
request.

## Keys and privacy

Each profile saves its own keys in **Settings → Market data**. They are sealed
with the server key (`PLAID_ENCRYPTION_KEY`) in `profile_secrets` and never sent
back. Without the server key nothing can be saved.

Prices are public, so they are stored once for the whole server, not per
profile, and nothing records who looked up what. A stored ticker shows only that
someone on the server asked about it. Nothing of anyone's accounts is sent to a
provider: only tickers and search words. The log holds counts and codes, never
a ticker, a search or a provider's message (`market.request`,
`market.refresh`, [LOGS.md](LOGS.md)).

## Terms of use

Tiingo's free and paid individual plans are for **personal, internal use only**,
and the data may not be redistributed in any form. Big Money fits: each person
brings their own key and sees prices only on their own server. Do not publish
the stored prices, share them with others, or put them in a public report.
Alpha Vantage's terms are similar.

## Getting a free key

1. **Tiingo:** sign up at [tiingo.com](https://www.tiingo.com/), then copy the
   token from [Account → API → Token](https://www.tiingo.com/account/api/token).
2. **Alpha Vantage (optional):** claim a free key at
   [alphavantage.co/support/#api-key](https://www.alphavantage.co/support/#api-key).
3. In Big Money, open **Settings → Market data**, paste each key and press
   **Save**.

## API

Routes on the sync server, each with a loot-core handler
(`packages/loot-core/src/server/market-data/app.ts`). All need a session and
the caller's profile (`validateSessionMiddleware`, `requireProfileMiddleware`);
none needs a budget, and read-only keys open none of them.

| Route                         | Handler                    | Body                                           |
| ----------------------------- | -------------------------- | ---------------------------------------------- |
| `GET /market-data/settings`   | `market-data-settings-get` |                                                |
| `PATCH /market-data/settings` | `market-data-settings-set` | `{tiingoKey?, alphaVantageKey?}`, null removes |
| `POST /market-data/search`    | `market-data-search`       | `{query}`, 1–64 characters                     |
| `POST /market-data/quote`     | `market-data-quotes`       | `{symbols}`, 1–50 tickers                      |
| `POST /market-data/history`   | `market-data-history`      | `{symbol, range}`                              |

Types are in `packages/loot-core/src/types/models/market-data.ts`. Refusals:
`market-data-no-key` (409), `market-data-not-found` (404),
`market-data-rate-limited` (429), `market-data-key-refused` and
`market-data-unavailable` (502), `market-data-invalid` and
`market-data-invalid-key` (400), `secrets-key-missing` (503).

## Storage

Migration `1798700000000-market-data`, in the account database:

- `market_instruments`: one row per ticker, with what search said about it, the
  first day of its history, the last day stored, and when a provider was last
  asked.
- `market_quotes`: the latest quote per ticker.
- `market_daily_bars`: one row per ticker, source and day.

## Not verified yet

No request has been made to Tiingo or Alpha Vantage with a real key; the
adapters are tested against invented responses in each provider's documented
shape. `/iex/?tickers=` for several tickers at once is widely used but not on
Tiingo's documentation page, which shows `/iex/<ticker>`.
