import type {
  MarketBar,
  PortfolioAccountSummary,
  PortfolioActivity,
  PortfolioActivityCoverage,
  PortfolioHoldingHistory,
  PortfolioQuantity,
} from '@actual-app/core/types/models';

import type { PortfolioPosition } from './holdingRows';
import { unitsAt } from './marketPrices';

// What a holding was worth on days before it was first read (W5.8): the
// shares held each day, worked back from today's through the trades, times
// that day's market close. Pure; every figure is exact.

/** Why the shares held cannot be worked back, so the chart keeps its reads. */
export type ValueGap =
  /** A short position: its value is a debt, not worked out here. */
  | 'short'
  /** An account that holds it has no activity read. */
  | 'no-activity'
  /** Activity was not read up to the account's last holdings read. */
  | 'activity-behind'
  /** A record was refused, so a trade may be missing. */
  | 'refused'
  /** The trades explain more shares than are held. */
  | 'shares'
  /** No market close in the days the trades cover. */
  | 'no-prices';

export type ValueReconstruction =
  | {
      kind: 'reconstructed';
      /** The first day worked out: the latest start of the accounts' activity. */
      from: string;
      /**
       * The closes stop before a split no record explains, so the line starts
       * after it.
       */
      isCutBySplit: boolean;
      /** Each trading day with a close, oldest first, in minor units. */
      points: Array<{ date: string; value: bigint }>;
    }
  | { kind: 'kept'; gap: ValueGap };

type ReconstructionInput = {
  /** The holding's positions now, in one currency. */
  positions: readonly PortfolioPosition[];
  /** The holding's records at those accounts. */
  activity: readonly PortfolioActivity[];
  coverage: readonly PortfolioActivityCoverage[];
  /** The accounts that hold it, for the day of their last read. */
  accounts: readonly PortfolioAccountSummary[];
  /** Daily bars, oldest first. */
  bars: readonly MarketBar[];
  currency: { code: string; scale: number };
};

/** `value` × 10^-`scale` at `target` digits, half away from zero. */
export function roundHalfAwayFromZero(
  value: bigint,
  scale: number,
  target: number,
) {
  if (scale <= target) return value * 10n ** BigInt(target - scale);
  const divisor = 10n ** BigInt(scale - target);
  const magnitude = value < 0n ? -value : value;
  let rounded = magnitude / divisor;
  if ((magnitude % divisor) * 2n >= divisor) rounded += 1n;
  return value < 0n ? -rounded : rounded;
}

function sharesAt(quantity: PortfolioQuantity, scale: number) {
  return BigInt(quantity.units) * 10n ** BigInt(scale - quantity.scale);
}

// The adjusted close over the close moves by a split's size on its day, and
// by a dividend's few percent: past this, the day had a split.
const SPLIT_RATIO = 1.25;

/**
 * The shares held each day, worked back from today's, times the day's close.
 * Only when every account holding it has its activity read from a day on,
 * through its last holdings read, with nothing refused, and the trades never
 * explain more shares than held. A split the closes show and no record
 * explains starts the line after it.
 */
export function reconstructValue({
  positions,
  activity,
  coverage,
  accounts,
  bars,
  currency,
}: ReconstructionInput): ValueReconstruction {
  if (positions.some(({ side }) => side === 'short')) {
    return { kind: 'kept', gap: 'short' };
  }
  const accountIds = new Set([
    ...positions.map(({ accountId }) => accountId),
    ...activity.map(({ accountId }) => accountId),
  ]);
  let from = '';
  for (const accountId of accountIds) {
    const read = coverage.find(entry => entry.accountId === accountId);
    if (!read) return { kind: 'kept', gap: 'no-activity' };
    if (read.hasRefused) return { kind: 'kept', gap: 'refused' };
    const account = accounts.find(entry => entry.accountId === accountId);
    const lastRead = account?.observedAt?.slice(0, 10) ?? null;
    if (lastRead !== null && read.to < lastRead) {
      return { kind: 'kept', gap: 'activity-behind' };
    }
    if (read.from > from) from = read.from;
  }

  const records = activity.filter(
    ({ accountId, quantity }) =>
      accountIds.has(accountId) && quantity.units !== '0',
  );
  const scale = Math.max(
    0,
    ...positions.map(({ quantity }) => quantity.scale),
    ...records.map(({ quantity }) => quantity.scale),
  );
  const heldNow = positions.reduce(
    (sum, { quantity }) => sum + sharesAt(quantity, scale),
    0n,
  );
  const days = bars.filter(
    bar =>
      bar.day >= from &&
      bar.close.code === currency.code &&
      bar.adjClose.code === currency.code,
  );
  if (days.length === 0) return { kind: 'kept', gap: 'no-prices' };

  // Newest first: each record dated after a day is undone for it.
  const undo = [...records].sort((a, b) => b.date.localeCompare(a.date));
  const points: Array<{ date: string; value: bigint; shares: bigint }> = [];
  let shares = heldNow;
  let next = 0;
  let isCutBySplit = false;
  for (let index = days.length - 1; index >= 0; index--) {
    const bar = days[index];
    while (next < undo.length && undo[next].date > bar.day) {
      shares -= sharesAt(undo[next].quantity, scale);
      next++;
    }
    if (shares < 0n) return { kind: 'kept', gap: 'shares' };
    const exact = shares * BigInt(bar.close.units);
    points.push({
      date: bar.day,
      shares,
      value: roundHalfAwayFromZero(
        exact,
        scale + bar.close.scale,
        currency.scale,
      ),
    });
    const before = days[index - 1];
    if (before && isSplitBetween(before, bar, records)) {
      isCutBySplit = true;
      break;
    }
  }
  points.reverse();
  // Days before the first shares were bought say nothing: the line starts
  // with them.
  const firstHeld = points.findIndex(({ shares: count }) => count > 0n);
  if (firstHeld === -1) return { kind: 'kept', gap: 'no-prices' };
  const held = points
    .slice(firstHeld)
    .map(({ date, value }) => ({ date, value }));
  return {
    kind: 'reconstructed',
    from: held[0].date,
    isCutBySplit,
    points: held,
  };
}

function ratio(bar: MarketBar) {
  const scale = Math.max(bar.close.scale, bar.adjClose.scale);
  const close = Number(unitsAt(bar.close, scale));
  return close === 0 ? 1 : Number(unitsAt(bar.adjClose, scale)) / close;
}

function isSplitBetween(
  before: MarketBar,
  after: MarketBar,
  records: readonly PortfolioActivity[],
) {
  const change = ratio(after) / ratio(before);
  if (change < SPLIT_RATIO && change > 1 / SPLIT_RATIO) return false;
  // A record of the split itself, with its shares, explains it.
  return !records.some(
    ({ date, subtype }) =>
      date > before.day && date <= after.day && /split/i.test(subtype ?? ''),
  );
}

/**
 * The holding's value line with the worked-back days: each trading day from
 * the reconstruction's first, valued from the market, then the days read
 * after its last close as the server sent them. Cost is the server's, on the
 * days it has one.
 */
export function withMarketValue(
  points: PortfolioHoldingHistory['points'],
  reconstruction: Extract<ValueReconstruction, { kind: 'reconstructed' }>,
  currency: { code: string; scale: number },
): PortfolioHoldingHistory['points'] {
  const costs = new Map(points.map(({ date, cost }) => [date, cost]));
  const last = reconstruction.points.at(-1)?.date ?? '';
  return [
    ...reconstruction.points.map(({ date, value }) => ({
      date,
      value: { ...currency, minor: value.toString() },
      cost: costs.get(date) ?? null,
    })),
    ...points.filter(({ date }) => date > last),
  ];
}
