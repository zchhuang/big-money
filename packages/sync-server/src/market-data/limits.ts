// How often a profile's key may ask a provider, kept under the provider's
// free tier so that it never refuses us (MARKET_DATA.md, Limits). Pure but
// for the clock it is given. Counts live in memory and start full again at a
// restart; the monthly symbol count is seeded from the tickers the server
// asked about this month, whoever asked.
import type { ProviderId } from './models';
import { MarketDataFailure } from './models';

type Bucket = { capacity: number; perMs: number };

export type ProviderLimits = {
  buckets: Bucket[];
  /** Different tickers a month, or null for no such limit. */
  symbolsPerMonth: number | null;
};

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

export const DEFAULT_LIMITS: Record<ProviderId, ProviderLimits> = {
  // Tiingo's free tier: 50 requests an hour, 1,000 a day, 500 symbols a month.
  tiingo: {
    buckets: [
      { capacity: 50, perMs: HOUR_MS },
      { capacity: 1000, perMs: DAY_MS },
    ],
    symbolsPerMonth: 500,
  },
  // Alpha Vantage's free tier: 25 requests a day (and at most 5 a minute).
  alphavantage: {
    buckets: [
      { capacity: 5, perMs: 60_000 },
      { capacity: 25, perMs: DAY_MS },
    ],
    symbolsPerMonth: null,
  },
};

/** The month a time falls in, as Tiingo counts it: New York's. */
export function newYorkMonth(time: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date(time));
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get('year')}-${get('month')}`;
}

/**
 * About when the New York month `time` is in began: 04:00 UTC on the first,
 * midnight in summer time and an hour early in winter, which only counts a
 * few tickers of the month before.
 */
export function startOfNewYorkMonth(time: number): number {
  const [year, month] = newYorkMonth(time).split('-').map(Number);
  return Date.UTC(year, month - 1, 1, 4);
}

type Tokens = { level: number; at: number };

/** One key's allowance at one provider. */
function createAllowance(limits: ProviderLimits, now: () => number) {
  const tokens: Tokens[] = limits.buckets.map(bucket => ({
    level: bucket.capacity,
    at: now(),
  }));
  let pausedUntil = 0;
  let month = '';
  let symbols = new Set<string>();

  function refill(time: number) {
    limits.buckets.forEach((bucket, index) => {
      const current = tokens[index];
      const added = ((time - current.at) * bucket.capacity) / bucket.perMs;
      current.level = Math.min(bucket.capacity, current.level + added);
      current.at = time;
    });
  }

  return {
    /**
     * Takes one request for `requested` tickers, or refuses with how long to
     * wait. Takes nothing when it refuses.
     */
    take(requested: string[], seedMonth: () => string[]) {
      const time = now();
      if (time < pausedUntil) {
        throw new MarketDataFailure('LIMIT_REACHED', {
          retryAfterMs: pausedUntil - time,
        });
      }
      refill(time);
      const empty = limits.buckets.findIndex(
        (_bucket, index) => tokens[index].level < 1,
      );
      if (empty >= 0) {
        const bucket = limits.buckets[empty];
        throw new MarketDataFailure('LIMIT_REACHED', {
          retryAfterMs: Math.ceil(
            ((1 - tokens[empty].level) * bucket.perMs) / bucket.capacity,
          ),
        });
      }
      if (limits.symbolsPerMonth !== null) {
        const thisMonth = newYorkMonth(time);
        if (thisMonth !== month) {
          month = thisMonth;
          symbols = new Set(seedMonth());
        }
        const added = requested.filter(symbol => !symbols.has(symbol));
        if (symbols.size + added.length > limits.symbolsPerMonth) {
          throw new MarketDataFailure('LIMIT_REACHED', {
            retryAfterMs: nextMonthStart(time) - time,
          });
        }
        for (const symbol of added) symbols.add(symbol);
      }
      for (const current of tokens) current.level -= 1;
    },
    /** The provider said too many: ask nothing until it said to. */
    pause(ms: number) {
      pausedUntil = Math.max(pausedUntil, now() + ms);
    },
  };
}

function nextMonthStart(time: number) {
  const [year, month] = newYorkMonth(time).split('-').map(Number);
  return Date.UTC(year, month, 1, 5);
}

/** Every key's allowance, by profile and provider. */
export function createLimiter({
  limits = DEFAULT_LIMITS,
  now = Date.now,
  symbolsThisMonth = () => [],
}: {
  limits?: Record<ProviderId, ProviderLimits>;
  now?: () => number;
  /** Tickers the server asked any provider about this month. */
  symbolsThisMonth?: (since: number) => string[];
} = {}) {
  const allowances = new Map<string, ReturnType<typeof createAllowance>>();
  function allowance(profileId: string, provider: ProviderId) {
    const key = `${provider}\n${profileId}`;
    let found = allowances.get(key);
    if (!found) {
      found = createAllowance(limits[provider], now);
      allowances.set(key, found);
    }
    return found;
  }
  return {
    take(profileId: string, provider: ProviderId, symbols: string[]) {
      allowance(profileId, provider).take(symbols, () =>
        symbolsThisMonth(startOfNewYorkMonth(now())),
      );
    },
    pause(profileId: string, provider: ProviderId, ms: number) {
      allowance(profileId, provider).pause(ms);
    },
  };
}
export type Limiter = ReturnType<typeof createLimiter>;
