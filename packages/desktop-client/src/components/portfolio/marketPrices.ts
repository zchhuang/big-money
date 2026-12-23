import type {
  MarketAssetType,
  MarketBar,
  MarketHistory,
  MarketHistorySummary,
  MarketIntraday,
  MarketIntradayRange,
  PortfolioActivity,
  PortfolioHolding,
  PortfolioPrice,
} from '@actual-app/core/types/models';

import { PORTFOLIO_RANGES } from './valueSplit';
import type { ChartMark, ValuePoint } from './valueSplit';

// A holding's prices from public market data (W5.8): the line a chart draws,
// the change over a range, and the trades marked on it. Pure.

/** Price alone, or with dividends put back (the adjusted close). */
export type PriceMode = 'price' | 'total';

const ASSET_TYPES: Record<string, MarketAssetType> = {
  equity: 'stock',
  etf: 'etf',
  'mutual fund': 'mutual-fund',
};

/**
 * The market-data kind of a broker's security type: a stock, an ETF or a
 * mutual fund. Null for what market data does not cover (cash, bonds,
 * options, crypto).
 */
export function marketAssetTypeOf(type: string): MarketAssetType | null {
  return ASSET_TYPES[type.toLowerCase()] ?? null;
}

/**
 * Whether the history is of the holding's own listing: the same ticker, and
 * not stored as another kind of security, which would be someone else's
 * listing under the same letters (L034). A kind not known yet counts.
 */
export function isSameListing(
  history: MarketHistory,
  assetType: MarketAssetType,
): boolean {
  return (
    history.instrument.assetType === null ||
    history.instrument.assetType === assetType
  );
}

/** `price` in units of `scale`, which is at least its own. */
export function unitsAt(price: PortfolioPrice, scale: number): bigint {
  return BigInt(price.units) * 10n ** BigInt(scale - price.scale);
}

function priceOf(bar: MarketBar, mode: PriceMode) {
  return mode === 'price' ? bar.close : bar.adjClose;
}

/**
 * The bars as a line of closes (or adjusted closes), oldest first, in units
 * of the finest scale among them, and at least `minScale`: `scale` says
 * which. Only prices in `code` are drawn.
 */
export function priceLine(
  bars: readonly MarketBar[],
  mode: PriceMode,
  code: string,
  minScale = 0,
): { points: ValuePoint[]; scale: number } {
  const kept = bars.filter(bar => priceOf(bar, mode).code === code);
  const scale = Math.max(
    minScale,
    ...kept.map(bar => priceOf(bar, mode).scale),
  );
  return {
    points: kept.map(bar => ({
      date: bar.day,
      value: unitsAt(priceOf(bar, mode), scale),
      putIn: null,
    })),
    scale,
  };
}

/**
 * How much the price moved over the range and by what percent, from the
 * history's own figures (worked out from its daily closes). The amount is to
 * the digits of the closes themselves, half away from zero, since an
 * adjusted close carries more. Null with fewer than two days.
 */
export function rangeChange(
  summary: MarketHistorySummary | null,
  mode: PriceMode,
): { amount: PortfolioPrice; percent: number } | null {
  if (!summary || summary.days < 2) return null;
  const first = mode === 'price' ? summary.first.close : summary.first.adjClose;
  const last = mode === 'price' ? summary.last.close : summary.last.adjClose;
  if (first.code !== last.code) return null;
  const scale = Math.max(first.scale, last.scale);
  const target = Math.min(
    scale,
    Math.max(summary.first.close.scale, summary.last.close.scale),
  );
  const exact = unitsAt(last, scale) - unitsAt(first, scale);
  const divisor = 10n ** BigInt(scale - target);
  const size = exact < 0n ? -exact : exact;
  const rounded = size / divisor + ((size % divisor) * 2n >= divisor ? 1n : 0n);
  return {
    amount: {
      code: last.code,
      scale: target,
      units: (exact < 0n ? -rounded : rounded).toString(),
    },
    percent: mode === 'price' ? summary.priceReturnPct : summary.totalReturnPct,
  };
}

/**
 * The buys and sales of the holding inside the line, each on the first bar
 * on or after its day (a week's or month's bar is dated its last day).
 * `label` names each in the tooltip.
 */
export function tradeMarks(
  activity: readonly PortfolioActivity[],
  points: readonly ValuePoint[],
  label: (record: PortfolioActivity) => string,
): ChartMark[] {
  const first = points.at(0)?.date;
  const last = points.at(-1)?.date;
  if (!first || !last) return [];
  return activity.flatMap(record => {
    const kind =
      record.type === 'buy' ? 'buy' : record.type === 'sell' ? 'sell' : null;
    if (!kind || record.quantity.units === '0') return [];
    if (record.date < first || record.date > last) return [];
    const at = points.find(({ date }) => date >= record.date);
    return at ? [{ date: at.date, kind, label: label(record) }] : [];
  });
}

/**
 * A price chart's ranges: a day and five sessions from the IEX feed, then
 * the daily ranges. 5D counts trading sessions, not calendar days.
 */
export const PRICE_RANGES = ['1D', '5D', ...PORTFOLIO_RANGES] as const;
export type PriceRange = (typeof PRICE_RANGES)[number];

export const INTRADAY_RANGES = {
  '1D': '1d',
  '5D': '5d',
} as const satisfies Partial<Record<PriceRange, MarketIntradayRange>>;
export type IntradayRange = keyof typeof INTRADAY_RANGES;

export function isIntradayRange(range: PriceRange): range is IntradayRange {
  return Object.hasOwn(INTRADAY_RANGES, range);
}

/** A mutual fund is priced once a day, so it has no 1D or 5D. */
export function priceRangesOf(
  assetType: MarketAssetType | null,
): readonly PriceRange[] {
  return assetType === 'mutual-fund' ? PORTFOLIO_RANGES : PRICE_RANGES;
}

/**
 * The intraday bars as a line, with where each sits along an axis that puts
 * the sessions end to end and leaves out the hours between: one slot per
 * bar, `slots` to a session, so a session still trading leaves room for the
 * rest of it. Only prices in `code` are drawn.
 */
export function intradayLine(
  intraday: MarketIntraday,
  code: string,
  minScale = 0,
): {
  points: ValuePoint[];
  scale: number;
  /** Where each point sits, in slots from the first session's opening. */
  positions: number[];
  /** Slots in one session. */
  slots: number;
} {
  const size = intraday.intervalMinutes * 60_000;
  const first = intraday.sessions[0];
  const slots = first
    ? Math.round(
        (Date.parse(first.closesAt) - Date.parse(first.opensAt)) / size,
      )
    : 0;
  const sessionIndex = new Map(
    intraday.sessions.map((session, index) => [session.day, index] as const),
  );
  const kept = intraday.bars.flatMap(bar => {
    if (bar.close.code !== code) return [];
    const session = intraday.sessions.find(
      ({ opensAt, closesAt }) => bar.time >= opensAt && bar.time < closesAt,
    );
    if (!session) return [];
    const slot = Math.floor(
      (Date.parse(bar.time) - Date.parse(session.opensAt)) / size,
    );
    return [{ bar, at: (sessionIndex.get(session.day) ?? 0) * slots + slot }];
  });
  const scale = Math.max(minScale, ...kept.map(({ bar }) => bar.close.scale));
  return {
    points: kept.map(({ bar }) => ({
      date: bar.time,
      value: unitsAt(bar.close, scale),
      putIn: null,
    })),
    scale,
    positions: kept.map(({ at }) => at),
    slots,
  };
}

/**
 * How far the last price is from an earlier one (the close before a range,
 * or before today), and by what
 * percent (two places). Null without the earlier one, or in another currency.
 */
export function changeFrom(
  previousClose: PortfolioPrice | null,
  last: PortfolioPrice | undefined,
): { amount: PortfolioPrice; percent: number } | null {
  if (!previousClose || !last || previousClose.code !== last.code) return null;
  const scale = Math.max(previousClose.scale, last.scale);
  const before = unitsAt(previousClose, scale);
  if (before === 0n) return null;
  const amount = unitsAt(last, scale) - before;
  // In hundredths of a percent, half away from zero.
  const basisPoints = (amount * 20_000n) / before;
  const rounded = (basisPoints + (basisPoints < 0n ? -1n : 1n)) / 2n;
  return {
    amount: { code: last.code, scale, units: amount.toString() },
    percent: Number(rounded) / 100,
  };
}

/**
 * The user's holding of a listing, by ticker and kind (L034), or null. A
 * kind not known yet counts, as for the charts.
 */
export function holdingOf(
  positions: ReadonlyArray<
    Pick<PortfolioHolding, 'holdingId' | 'ticker' | 'type'>
  >,
  symbol: string,
  assetType: MarketAssetType | null,
): string | null {
  const found = positions.find(
    position =>
      position.ticker?.toUpperCase() === symbol &&
      marketAssetTypeOf(position.type) !== null &&
      (assetType === null || marketAssetTypeOf(position.type) === assetType),
  );
  return found?.holdingId ?? null;
}
