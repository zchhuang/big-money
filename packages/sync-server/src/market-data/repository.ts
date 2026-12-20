// Storage of the server's public market data (schema.ts). Prices go in and
// out as exact decimals. No profile: this data belongs to no one.
import type Database from 'better-sqlite3';

import type { Price } from '#financial/portfolio/models';
import { decimalToPrice } from '#financial/portfolio/numbers';

import type {
  MarketAssetType,
  MarketBar,
  MarketInstrument,
  MarketQuote,
  ProviderId,
} from './models';
import { priceToDecimal } from './models';

/** What is stored about a ticker besides its prices. */
export type StoredInstrument = MarketInstrument & {
  historyStart: string | null;
  barsThrough: string | null;
  historyCheckedAt: number | null;
  /** When a provider was last asked about it, or null if never. */
  requestedAt: number | null;
};

type InstrumentRow = {
  symbol: string;
  name: string | null;
  asset_type: MarketAssetType | null;
  exchange: string | null;
  is_active: number;
  history_start: string | null;
  bars_through: string | null;
  history_checked_at: number | null;
  requested_at: number | null;
};
type QuoteRow = {
  symbol: string;
  source: ProviderId;
  currency: string;
  price: string;
  previous_close: string | null;
  as_of: string;
  fetched_at: number;
};
type BarRow = {
  day: string;
  currency: string;
  open: string | null;
  high: string | null;
  low: string | null;
  close: string;
  adj_close: string;
  volume: number | null;
};

function price(decimal: string, currency: string): Price {
  return decimalToPrice(decimal, currency);
}
function maybePrice(decimal: string | null, currency: string): Price | null {
  return decimal === null ? null : price(decimal, currency);
}
function decimal(value: Price | null): string | null {
  return value === null ? null : priceToDecimal(value);
}

function toBar(row: BarRow): MarketBar {
  return {
    day: row.day,
    open: maybePrice(row.open, row.currency),
    high: maybePrice(row.high, row.currency),
    low: maybePrice(row.low, row.currency),
    close: price(row.close, row.currency),
    adjClose: price(row.adj_close, row.currency),
    volume: row.volume,
  };
}

function toInstrument(row: InstrumentRow): StoredInstrument {
  return {
    symbol: row.symbol,
    name: row.name,
    assetType: row.asset_type,
    exchange: row.exchange,
    isActive: row.is_active === 1,
    historyStart: row.history_start,
    barsThrough: row.bars_through,
    historyCheckedAt: row.history_checked_at,
    requestedAt: row.requested_at,
  };
}

export function createMarketDataRepository(db: Database.Database) {
  const instrumentBySymbol = db.prepare<[string], InstrumentRow>(
    'SELECT * FROM market_instruments WHERE symbol = ?',
  );

  function ensureInstrument(symbol: string, now: number) {
    db.prepare(
      'INSERT INTO market_instruments(symbol, updated_at) VALUES (?, ?) ON CONFLICT(symbol) DO NOTHING',
    ).run(symbol, now);
  }

  return {
    instrument(symbol: string): StoredInstrument | null {
      const row = instrumentBySymbol.get(symbol);
      return row ? toInstrument(row) : null;
    },

    /** Tickers with stored history, for the nightly refresh. */
    symbolsWithHistory(): string[] {
      return db
        .prepare<[], { symbol: string }>(
          'SELECT symbol FROM market_instruments WHERE history_start IS NOT NULL ORDER BY symbol',
        )
        .all()
        .map(row => row.symbol);
    },

    /** Tickers a provider was asked about since `since`. */
    symbolsRequestedSince(since: number): string[] {
      return db
        .prepare<[number], { symbol: string }>(
          'SELECT symbol FROM market_instruments WHERE requested_at >= ?',
        )
        .all(since)
        .map(row => row.symbol);
    },

    /**
     * Records what a search or a description said. A field it does not know
     * (null) keeps what was stored.
     */
    describeInstruments(instruments: MarketInstrument[], now: number) {
      const upsert = db.prepare(
        `INSERT INTO market_instruments(symbol, name, asset_type, exchange, is_active, updated_at)
         VALUES (@symbol, @name, @assetType, @exchange, @isActive, @now)
         ON CONFLICT(symbol) DO UPDATE SET
           name = coalesce(excluded.name, name),
           asset_type = coalesce(excluded.asset_type, asset_type),
           exchange = coalesce(excluded.exchange, exchange),
           is_active = excluded.is_active,
           updated_at = excluded.updated_at`,
      );
      db.transaction(() => {
        for (const instrument of instruments) {
          upsert.run({
            ...instrument,
            isActive: instrument.isActive ? 1 : 0,
            now,
          });
        }
      })();
    },

    markRequested(symbols: string[], now: number) {
      const mark = db.prepare(
        'UPDATE market_instruments SET requested_at = ? WHERE symbol = ?',
      );
      db.transaction(() => {
        for (const symbol of symbols) {
          ensureInstrument(symbol, now);
          mark.run(now, symbol);
        }
      })();
    },

    quotes(symbols: string[]): (MarketQuote & { fetchedAt: number })[] {
      const read = db.prepare<[string], QuoteRow>(
        'SELECT * FROM market_quotes WHERE symbol = ?',
      );
      return symbols.flatMap(symbol => {
        const row = read.get(symbol);
        if (!row) return [];
        return [
          {
            symbol: row.symbol,
            price: price(row.price, row.currency),
            previousClose: maybePrice(row.previous_close, row.currency),
            asOf: row.as_of,
            source: row.source,
            fetchedAt: row.fetched_at,
          },
        ];
      });
    },

    saveQuotes(
      quotes: Omit<MarketQuote, 'source'>[],
      source: ProviderId,
      now: number,
    ) {
      const upsert = db.prepare(
        `INSERT INTO market_quotes(symbol, source, currency, price, previous_close, as_of, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(symbol) DO UPDATE SET source = excluded.source,
           currency = excluded.currency, price = excluded.price,
           previous_close = excluded.previous_close, as_of = excluded.as_of,
           fetched_at = excluded.fetched_at`,
      );
      db.transaction(() => {
        for (const quote of quotes) {
          ensureInstrument(quote.symbol, now);
          upsert.run(
            quote.symbol,
            source,
            quote.price.code,
            priceToDecimal(quote.price),
            decimal(quote.previousClose),
            quote.asOf,
            now,
          );
        }
      })();
    },

    /**
     * Stores days of history in one transaction, replacing stored days (a
     * split or dividend changes every adjusted close before it), and moves
     * the instrument's markers. `historyStart` is set only by a backfill.
     */
    saveBars(
      symbol: string,
      bars: MarketBar[],
      marks: { historyStart?: string | null; checkedAt: number },
    ) {
      const upsert = db.prepare(
        `INSERT INTO market_daily_bars(symbol, source, day, currency, open, high, low, close, adj_close, volume, fetched_at)
         VALUES (?, 'tiingo', ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(symbol, source, day) DO UPDATE SET currency = excluded.currency,
           open = excluded.open, high = excluded.high, low = excluded.low,
           close = excluded.close, adj_close = excluded.adj_close,
           volume = excluded.volume, fetched_at = excluded.fetched_at`,
      );
      db.transaction(() => {
        ensureInstrument(symbol, marks.checkedAt);
        for (const bar of bars) {
          upsert.run(
            symbol,
            bar.day,
            bar.close.code,
            decimal(bar.open),
            decimal(bar.high),
            decimal(bar.low),
            priceToDecimal(bar.close),
            priceToDecimal(bar.adjClose),
            bar.volume,
            marks.checkedAt,
          );
        }
        const last = db
          .prepare<[string], { day: string | null }>(
            "SELECT max(day) AS day FROM market_daily_bars WHERE symbol = ? AND source = 'tiingo'",
          )
          .get(symbol)?.day;
        db.prepare(
          `UPDATE market_instruments SET bars_through = ?, history_checked_at = ?,
             history_start = CASE WHEN ? THEN ? ELSE history_start END,
             updated_at = ?
           WHERE symbol = ?`,
        ).run(
          last ?? null,
          marks.checkedAt,
          marks.historyStart !== undefined ? 1 : 0,
          marks.historyStart ?? null,
          marks.checkedAt,
          symbol,
        );
      })();
    },

    /** Stored days from `from` to `to`, inclusive; null for no bound. */
    bars(
      symbol: string,
      from: string | null,
      to: string | null = null,
    ): MarketBar[] {
      return db
        .prepare<[string, string, string], BarRow>(
          `SELECT day, currency, open, high, low, close, adj_close, volume
           FROM market_daily_bars WHERE symbol = ? AND source = 'tiingo' AND day >= ? AND day <= ?
           ORDER BY day`,
        )
        .all(symbol, from ?? '', to ?? '9999-12-31')
        .map(toBar);
    },

    /**
     * Stored tickers whose ticker starts with, or name holds, the words:
     * the exact ticker first, then those with history. Asks no provider.
     */
    searchStored(query: string, limit = 20): MarketInstrument[] {
      const words = query.trim().replace(/[\\%_]/g, '\\$&');
      return db
        .prepare<[string, string, string, number], InstrumentRow>(
          `SELECT * FROM market_instruments
           WHERE symbol LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\'
           ORDER BY symbol = ? DESC, history_start IS NULL, symbol LIMIT ?`,
        )
        .all(
          `${words.toUpperCase()}%`,
          `%${words}%`,
          query.trim().toUpperCase(),
          limit,
        )
        .map(row => {
          const { symbol, name, assetType, exchange, isActive } =
            toInstrument(row);
          return { symbol, name, assetType, exchange, isActive };
        });
    },

    latestBar(symbol: string): MarketBar | null {
      const row = db
        .prepare<[string], BarRow>(
          `SELECT day, currency, open, high, low, close, adj_close, volume
           FROM market_daily_bars WHERE symbol = ? AND source = 'tiingo'
           ORDER BY day DESC LIMIT 1`,
        )
        .get(symbol);
      return row ? toBar(row) : null;
    },
  };
}
export type MarketDataRepository = ReturnType<
  typeof createMarketDataRepository
>;
