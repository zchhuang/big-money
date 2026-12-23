# Market Data

Big Money can look up any US stock, ETF or mutual fund by ticker or name, get
its latest price, and keep its daily price history on the server (W5.8,
architecture ledger L065). It lives in `packages/sync-server/src/market-data/`.
The search screen, the security page and watchlists are later work; this is the
server, its loot-core handlers, the key setting, and the holding page's charts.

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
- **Querying history.** The same route reads a stored history between two days
  (`from`, `to`) or over a range, as daily, weekly or monthly bars, and says
  which trading days have no stored bar. It works out figures from the stored
  daily bars of those days only: the return from the first close to the last,
  with dividends (adjusted close) and without (close), the yearly rate over a
  year or more, the largest fall of the adjusted close from an earlier high,
  and the highest and lowest close. See [Querying](#querying).
- **Backfill of holdings.** The `market-data.backfill` job reads the whole
  history of every security the profile holds that has none stored yet,
  matched by ticker and type (a ticker stored as another kind of security is
  skipped, L034). It is queued when a Tiingo key is saved, at every server
  start and each night, and asks nothing when every holding has history. It
  reads at most 20 tickers a run (two requests each, 40 of Tiingo's 50 an
  hour), then waits an hour for the rest; at a limit it waits as long as the
  limit says. Tickers never asked about go first, so one the provider does not
  know is tried again only after the others. Saving a key never fails for it.
- **Nightly refresh.** The `market-data.refresh` job runs at 01:30 New York time
  for each profile with a Tiingo key. It queues the backfill, then brings up to
  date every ticker with stored history. Tickers that are current cost no
  request. At a limit it stops and retries when the limit allows; what it
  stored stays.

Prices are exact decimals, read from the decimal the provider printed and
stored as text, never as floating point. Provider bars are a source of their
own: they never replace the closes a broker reports through Plaid.

## Screens that use it

Since 2026-12-22, a holding's page (`components/portfolio/`):

- **Price chart** (`PriceChart.tsx`). It asks `market-data-history` for the
  holding's ticker when its type is a stock, ETF or mutual fund, and draws the
  answer only when the ticker is not stored as another kind of security
  (L034; a kind not known yet counts). Ranges 1M, 3M, 6M, YTD, 1Y (daily
  bars), 5Y (weekly) and Max (monthly), each back from the last stored day; a
  toggle between the close and the adjusted close ("Total return"); the change
  and percent over the range from the history's `summary`; the hover shows the
  day and price; buys and sales are triangles (up, down) and the average cost a
  dashed level, hidden in privacy mode. Without a key, for a ticker no
  provider knows, or when market data cannot be reached, it draws the closes
  the broker sent, as before, and says why.
- **Value over time** (`marketValue.ts`, pure). When every account that holds
  it, or traded it, has its activity read from a day on, through its last
  holdings read, with nothing refused, the shares held each day are worked
  back from today's through the trades and valued at that day's close, back
  to the latest start of those accounts' activity (24 months after **Load
  history**). Otherwise it keeps the values read, and says why: a short, no
  activity, activity behind, a refused record, trades that explain more
  shares than held, or no closes. A split the closes show (the adjusted close
  over the close moves by a quarter or more) and no record explains starts
  the line after it.

The portfolio page's value chart has the same ranges, but its history is still
only the days read: summing the worked-back values over every holding is later
work.

**Development and e2e servers** set `MARKET_DATA_FIXTURE=1`
(`yarn start:test-server`, and `e2e/server/start-server.mjs` with the
financial store): the demo's invented prices from 2019 stand in for Tiingo for
every profile, with no key and no network (`market-data/demo.ts`). A
deployment (no `NODE_ENV` of `development` or `test`) never has it.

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
none needs a budget. A read-only key opens `search` and `history` only, and
with one they ask no provider and store nothing: `search` looks only through
the tickers stored on the server (`source: 'stored'`), and `history` reads only
stored bars (`storedOnly: true`). Both still need a saved Tiingo or Alpha
Vantage key on the profile, as with a login.

| Route                         | Handler                    | Body                                           |
| ----------------------------- | -------------------------- | ---------------------------------------------- |
| `GET /market-data/settings`   | `market-data-settings-get` |                                                |
| `PATCH /market-data/settings` | `market-data-settings-set` | `{tiingoKey?, alphaVantageKey?}`, null removes |
| `POST /market-data/search`    | `market-data-search`       | `{query}`, 1–64 characters                     |
| `POST /market-data/quote`     | `market-data-quotes`       | `{symbols}`, 1–50 tickers                      |
| `POST /market-data/history`   | `market-data-history`      | `MarketHistoryQuery`, below                    |

Types are in `packages/loot-core/src/types/models/market-data.ts`. Refusals:
`market-data-no-key` (409), `market-data-not-found` (404),
`market-data-not-stored` (404: nothing stored, and no provider to be asked),
`market-data-rate-limited` (429), `market-data-key-refused` and
`market-data-unavailable` (502), `market-data-invalid` and
`market-data-invalid-key` (400), `secrets-key-missing` (503).

## Querying

`POST /market-data/history` takes:

| Field      | Meaning                                                                    |
| ---------- | -------------------------------------------------------------------------- |
| `symbol`   | The ticker                                                                 |
| `range`    | `1m` … `max`, back from the last stored day. Default `1y`; not with `from` |
| `from`     | First day, `YYYY-MM-DD`                                                    |
| `to`       | Last day. Default: the last stored day                                     |
| `interval` | `daily` (default), `weekly` or `monthly`                                   |
| `refresh`  | `false` reads only what is stored. Ignored with a read-only key: never     |

The answer (`MarketHistory`) has the bars, oldest first, with every field:
open, high, low, close, adjusted close and volume. A weekly or monthly bar has
the period's first open, highest high, lowest low, last closes and the volume
added up, and is dated the period's last stored trading day. Also:

- `from` and `to`: the first and last stored days the answer covers;
  `through`: the last day stored; `historyStart`: the provider's first day.
- `missingDays` (at most 100) and `missingDayCount`: trading days from `from`
  (or the history's first day) to the last day covered with no stored bar.
  The calendar knows the exchange's standing holidays and its one-off closings
  since 1994; days after `through` are not counted, since they are not stored
  yet.
- `summary`: from the daily bars, whatever the interval. Prices stay exact
  (`{code, scale, units}`); percents are numbers rounded to two places.
  `maxDrawdown` is null when the adjusted close never fell.
- `stale` (the provider could not be asked) and `storedOnly` (it was not).

The command line and Claude ask the same route:

```bash
# Monthly closes since 2020, as CSV
actual market history FXAIX --from 2020-01-01 --interval monthly --format csv
# Two tickers over five years, one row each: returns, largest fall, extremes
actual market history VTI FXAIX --range 5y --summary --format table
# Only some columns
actual market history VTI --range 1m --fields close,adjClose,volume --format csv
# Find a ticker
actual market search fidelity 500
```

`--format` is the global one (`json`, `table`, `csv`; JSON by default, with
prices as exact decimals). Missing days and whether anything was fetched go to
standard error, so CSV stays clean. With a read-only key nothing is fetched; a
ticker not stored yet says so. With a login, a ticker is brought up to date
first, and its first time its whole history is read; `--stored` asks nothing.
From Claude, `market_history` and `market_search`
([ASSISTANT_ACCESS.md](ASSISTANT_ACCESS.md#what-it-answers)).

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
