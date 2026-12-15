import type { Security } from './models';

// One security held at several brokers (W5.1). Each connection names
// securities its own way, so the same fund at two brokers is stored as two
// securities. Pure.

function tickerKey(security: Security) {
  // Cash is joined by currency, not by name. Without a close there is no
  // currency, and a ticker alone can be two companies in two countries.
  if (!security.ticker || !security.closePrice) return null;
  return JSON.stringify([
    security.ticker.toUpperCase(),
    security.type,
    security.closePrice.code,
  ]);
}

/**
 * Each security's holding ID: the ID of the first stored security it is the
 * same as, so linking another broker later does not change it. The same FIGI
 * is the same security. So is the same ticker, type and currency, unless the
 * ones that share it carry two different FIGIs: then only FIGI joins them.
 * `securities` are in the order they were stored.
 */
export function matchHoldings(
  securities: readonly Security[],
): ReadonlyMap<string, string> {
  const byFigi = new Map<string, string>();
  const figis = new Map<string, Set<string>>();
  for (const security of securities) {
    const key = tickerKey(security);
    if (key && security.figi) {
      figis.set(key, (figis.get(key) ?? new Set()).add(security.figi));
    }
  }
  const byTicker = new Map<string, string>();
  const ids = new Map<string, string>();
  for (const security of securities) {
    const key = tickerKey(security);
    const ticker = key && (figis.get(key)?.size ?? 0) <= 1 ? key : null;
    const id =
      (security.figi ? byFigi.get(security.figi) : undefined) ??
      (ticker ? byTicker.get(ticker) : undefined) ??
      security.id;
    ids.set(security.id, id);
    if (security.figi && !byFigi.has(security.figi)) {
      byFigi.set(security.figi, id);
    }
    if (ticker && !byTicker.has(ticker)) byTicker.set(ticker, id);
  }
  return ids;
}
