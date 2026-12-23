// Market data for one profile's keys (W5.8): which provider answers, the
// fallback, the limits, and the stored history. Tiingo answers first and is
// the only source of history; Alpha Vantage stands in for search and quotes.
import type {
  MarketHistory,
  MarketHistoryQuery,
  MarketQuotes,
  MarketSearchResult,
} from '@actual-app/core/types/models';

import { dayAfter } from '#financial/portfolio/trading-days';
import { log } from '#logging/logger';

import { latestClosedDay, quoteFreshForMs, rangeStart } from './clock';
import type { Limiter } from './limits';
import type {
  MarketDataProvider,
  MarketQuote,
  ProviderId,
  QuoteProvider,
} from './models';
import { isMarketDataFailure, MarketDataFailure } from './models';
import {
  MAX_MISSING_LISTED,
  missingTradingDays,
  resample,
  summarize,
} from './query';
import type { MarketDataRepository } from './repository';

/** Requests already on their way, shared by everyone who asks the same. */
export type InFlight = Map<string, Promise<unknown>>;

/**
 * A stored history is asked again for a missing day at most this often, so a
 * day the provider has not published yet (or a holiday the calendar does not
 * know) costs one request in six hours, not one a page view.
 */
export const RECHECK_MS = 6 * 60 * 60_000;

type Call = 'search' | 'quote' | 'meta' | 'daily';

export type MarketDataServiceOptions = {
  profileId: string;
  repository: MarketDataRepository;
  limiter: Limiter;
  inFlight: InFlight;
  tiingo: MarketDataProvider | null;
  alphaVantage: QuoteProvider | null;
  now?: () => number;
};

export type RefreshResult = 'current' | 'updated' | 'backfilled';

export function createMarketDataService({
  profileId,
  repository,
  limiter,
  inFlight,
  tiingo,
  alphaVantage,
  now = Date.now,
}: MarketDataServiceOptions) {
  function once<T>(key: string, run: () => Promise<T>): Promise<T> {
    const running = inFlight.get(key);
    if (running) return running as Promise<T>;
    const started = run().finally(() => inFlight.delete(key));
    inFlight.set(key, started);
    return started;
  }

  /** One request to a provider, inside the key's limits, logged by counts. */
  async function ask<T>(
    provider: ProviderId,
    call: Call,
    symbols: string[],
    request: () => Promise<T>,
  ): Promise<T> {
    const started = now();
    try {
      limiter.take(profileId, provider, symbols);
    } catch (error) {
      log.warn('market.request', {
        provider,
        call,
        outcome: 'refused',
        code: isMarketDataFailure(error) ? error.code : undefined,
        symbols: symbols.length,
      });
      throw error;
    }
    if (symbols.length > 0) repository.markRequested(symbols, started);
    try {
      const result = await request();
      log.info('market.request', {
        provider,
        call,
        outcome: 'ok',
        symbols: symbols.length,
        ms: now() - started,
      });
      return result;
    } catch (error) {
      const failure = isMarketDataFailure(error)
        ? error
        : new MarketDataFailure('MALFORMED');
      if (failure.code === 'RATE_LIMITED') {
        limiter.pause(profileId, provider, failure.retryAfterMs ?? 0);
      }
      log.warn('market.request', {
        provider,
        call,
        outcome: 'failed',
        code: failure.code,
        status: failure.status ?? undefined,
        symbols: symbols.length,
        ms: now() - started,
      });
      throw failure;
    }
  }

  function requireTiingo(): MarketDataProvider {
    if (!tiingo) throw new MarketDataFailure('NO_KEY');
    return tiingo;
  }

  async function backfill(
    provider: MarketDataProvider,
    symbol: string,
    through: string,
    signal?: AbortSignal,
  ): Promise<RefreshResult> {
    const meta = await ask('tiingo', 'meta', [symbol], () =>
      provider.describe(symbol, signal),
    );
    if (!meta.startDate) throw new MarketDataFailure('NOT_FOUND');
    const stored = repository.instrument(symbol);
    repository.describeInstruments(
      [
        {
          symbol,
          name: meta.name,
          assetType: null,
          exchange: meta.exchange,
          isActive: stored?.isActive ?? true,
        },
      ],
      now(),
    );
    const end = meta.endDate && meta.endDate < through ? meta.endDate : through;
    const bars =
      meta.startDate > end
        ? []
        : await ask('tiingo', 'daily', [symbol], () =>
            provider.dailyBars(symbol, meta.startDate ?? end, end, signal),
          );
    repository.saveBars(symbol, bars, {
      historyStart: meta.startDate,
      checkedAt: now(),
    });
    return 'backfilled';
  }

  /**
   * Makes the stored history reach the latest published close: the whole
   * history the first time, then only the days after the last stored one.
   * A split or dividend among new days changes every adjusted close before
   * it, so then the whole history is read again. Idempotent.
   */
  async function refreshHistory(
    symbol: string,
    signal?: AbortSignal,
  ): Promise<RefreshResult> {
    const provider = requireTiingo();
    const latest = latestClosedDay(now());
    const stored = repository.instrument(symbol);
    if (!stored?.historyStart) {
      return backfill(provider, symbol, latest, signal);
    }
    if (stored.barsThrough && stored.barsThrough >= latest) return 'current';
    if (
      stored.historyCheckedAt !== null &&
      now() - stored.historyCheckedAt < RECHECK_MS
    ) {
      return 'current';
    }
    const from = stored.barsThrough
      ? dayAfter(stored.barsThrough)
      : stored.historyStart;
    const bars = await ask('tiingo', 'daily', [symbol], () =>
      provider.dailyBars(symbol, from, latest, signal),
    );
    if (bars.some(bar => bar.corporateAction)) {
      const history = stored.historyStart;
      const all = await ask('tiingo', 'daily', [symbol], () =>
        provider.dailyBars(symbol, history, latest, signal),
      );
      repository.saveBars(symbol, all, { checkedAt: now() });
      return 'backfilled';
    }
    repository.saveBars(symbol, bars, { checkedAt: now() });
    return 'updated';
  }

  async function search(
    query: string,
    signal?: AbortSignal,
  ): Promise<MarketSearchResult> {
    const providers = [tiingo, alphaVantage].filter(
      (provider): provider is QuoteProvider => provider !== null,
    );
    if (providers.length === 0) throw new MarketDataFailure('NO_KEY');
    return once(`search:${query.toLowerCase()}`, async () => {
      let failure: MarketDataFailure | null = null;
      for (const provider of providers) {
        try {
          const instruments = await ask(provider.id, 'search', [], () =>
            provider.search(query, signal),
          );
          repository.describeInstruments(instruments, now());
          return { instruments, source: provider.id };
        } catch (error) {
          if (!isMarketDataFailure(error) || error.code === 'ABORTED') {
            throw error;
          }
          failure ??= error;
        }
      }
      throw failure ?? new MarketDataFailure('UNAVAILABLE');
    });
  }

  async function askQuotes(
    provider: QuoteProvider,
    symbols: string[],
    signal?: AbortSignal,
  ): Promise<MarketQuote[]> {
    // Alpha Vantage answers one symbol a request, so each counts.
    const batches =
      provider.id === 'alphavantage' ? symbols.map(s => [s]) : [symbols];
    const quotes: MarketQuote[] = [];
    for (const batch of batches) {
      const answered = await ask(provider.id, 'quote', batch, () =>
        provider.quote(batch, signal),
      );
      repository.saveQuotes(answered, provider.id, now());
      quotes.push(
        ...answered.map(quote => ({ ...quote, source: provider.id })),
      );
    }
    return quotes;
  }

  /**
   * The latest price of each symbol: from the cache while fresh, then Tiingo,
   * then Alpha Vantage, then the last stored quote or daily close.
   */
  async function quotes(
    symbols: string[],
    signal?: AbortSignal,
  ): Promise<MarketQuotes> {
    if (!tiingo && !alphaVantage) throw new MarketDataFailure('NO_KEY');
    const time = now();
    const cached = repository.quotes(symbols);
    const found = new Map<string, MarketQuote>();
    for (const { fetchedAt, ...quote } of cached) {
      if (time - fetchedAt < quoteFreshForMs(time)) {
        found.set(quote.symbol, quote);
      }
    }
    let failure: MarketDataFailure | null = null;
    for (const provider of [tiingo, alphaVantage]) {
      const wanted = symbols.filter(symbol => !found.has(symbol));
      if (!provider || wanted.length === 0) continue;
      try {
        const answered = await once(
          `quote:${provider.id}:${[...wanted].sort().join(',')}`,
          () => askQuotes(provider, wanted, signal),
        );
        for (const quote of answered) found.set(quote.symbol, quote);
      } catch (error) {
        if (!isMarketDataFailure(error) || error.code === 'ABORTED') {
          throw error;
        }
        failure ??= error;
      }
    }
    for (const symbol of symbols.filter(symbol => !found.has(symbol))) {
      const stale = cached.find(quote => quote.symbol === symbol);
      const close = stale ? null : repository.latestBar(symbol);
      if (stale) {
        const { fetchedAt: _fetchedAt, ...quote } = stale;
        found.set(symbol, quote);
      } else if (close) {
        found.set(symbol, {
          symbol,
          price: close.close,
          previousClose: null,
          asOf: close.day,
          source: 'close',
        });
      }
    }
    if (found.size === 0 && failure) throw failure;
    return {
      quotes: symbols.flatMap(symbol => found.get(symbol) ?? []),
      missing: symbols.filter(symbol => !found.has(symbol)),
    };
  }

  /**
   * A ticker's stored daily history over a range or between two days, as
   * daily, weekly or monthly bars, with the trading days that are missing and
   * figures worked out from the stored closes. With `refresh`, it is brought
   * up to date first; when the provider cannot be asked then, what is stored
   * is sent, marked stale. Without, no provider is asked.
   */
  async function history(
    {
      symbol,
      range,
      from,
      to,
      interval = 'daily',
      refresh = true,
    }: MarketHistoryQuery,
    signal?: AbortSignal,
  ): Promise<MarketHistory> {
    requireTiingo();
    let stale = false;
    if (refresh) {
      try {
        await once(`history:${symbol}`, () => refreshHistory(symbol, signal));
      } catch (error) {
        const canServeStored =
          isMarketDataFailure(error) &&
          error.retryable &&
          repository.latestBar(symbol) !== null;
        if (!canServeStored) throw error;
        stale = true;
      }
    }
    const instrument = repository.instrument(symbol);
    const through = instrument?.barsThrough ?? null;
    if (!instrument || (!refresh && !through)) {
      throw new MarketDataFailure(refresh ? 'NOT_FOUND' : 'NOT_STORED');
    }
    const asked = from === undefined ? (range ?? '1y') : null;
    const first = asked ? through && rangeStart(asked, through) : from;
    const daily = through ? repository.bars(symbol, first ?? null, to) : [];
    // The days asked for that the history covers: from its first day (or
    // the first asked) to its last stored one (or the last asked).
    const opened = instrument.historyStart ?? daily[0]?.day ?? '';
    const start = first && first > opened ? first : opened;
    const end = to && through && to < through ? to : through;
    const missing =
      start && end && start <= end ? missingTradingDays(daily, start, end) : [];
    return {
      instrument: {
        symbol: instrument.symbol,
        name: instrument.name,
        assetType: instrument.assetType,
        exchange: instrument.exchange,
        isActive: instrument.isActive,
      },
      range: asked,
      from: daily[0]?.day ?? null,
      to: daily.at(-1)?.day ?? null,
      interval,
      bars: resample(daily, interval),
      through,
      historyStart: instrument.historyStart,
      stale,
      storedOnly: !refresh,
      missingDays: missing.slice(0, MAX_MISSING_LISTED),
      missingDayCount: missing.length,
      summary: summarize(daily),
    };
  }

  /** Tickers already stored on the server; asks no provider. */
  function searchStored(query: string): MarketSearchResult {
    if (!tiingo && !alphaVantage) throw new MarketDataFailure('NO_KEY');
    return { instruments: repository.searchStored(query), source: 'stored' };
  }

  return {
    hasHistoryProvider: tiingo !== null,
    search,
    quotes,
    history,
    searchStored,
    refreshHistory: (symbol: string, signal?: AbortSignal) =>
      once(`history:${symbol}`, () => refreshHistory(symbol, signal)),
  };
}
export type MarketDataService = ReturnType<typeof createMarketDataService>;
