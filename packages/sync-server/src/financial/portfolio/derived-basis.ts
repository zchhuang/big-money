import type { PortfolioBasisGap } from '@actual-app/core/types/models';

import type { Currency, Money } from '#financial/models';

import { coversPeriod, recordsOf } from './flows';
import type {
  Activity,
  ActivityCoverage,
  HoldingSnapshot,
  Position,
  Quantity,
  Security,
} from './models';
import { isSplitRecord } from './split-size';
import { divideHalfAwayFromZero, roundHalfAwayFromZero } from './valuation';

// A position's cost worked out from the account's trades (W5.3, first
// slice), for a broker that sends none. The trades are replayed oldest first
// into lots, first in first out. It never guesses: the result is trusted only
// when the trades explain every share held, and the shares they do not
// explain are unknown, never free. Pure: exact integers, no SQL, no clock.

/** Share counts are compared at 18 decimals, the finest a quantity has. */
const SHARE_SCALE = 18;
const SPLITS = new Set(['split', 'stock distribution']);
/** Records that move cost between securities: not worked out yet (W5.3). */
const CORPORATE_ACTIONS = new Set([
  'assignment',
  'exercise',
  'expire',
  'merger',
  'spin off',
]);

/** Shares bought together, as the trades say. A null cost is unknown. */
export type DerivedLot = {
  quantity: Quantity;
  cost: Money | null;
  /** Null for the shares held before the trades read. */
  purchasedOn: string | null;
};

/** What the trades say a position cost. */
export type DerivedBasis =
  | { source: 'derived'; cost: Money; lots: DerivedLot[]; since: string }
  | {
      source: 'partial';
      /** What the shares the trades explain cost, and how many they are. */
      cost: Money;
      quantity: Quantity;
      lots: DerivedLot[];
      gap: PortfolioBasisGap;
    }
  | { source: 'unknown'; gap: PortfolioBasisGap };

/** A position, with what its trades say it cost when the broker says not. */
export type BasedPosition = Position & { derived?: DerivedBasis };

type Lot = {
  shares: bigint;
  cost: bigint | null;
  purchasedOn: string | null;
  /** Why the cost is null. */
  gap: PortfolioBasisGap | null;
};

function sharesOf({ units, scale }: Quantity) {
  return BigInt(units) * 10n ** BigInt(SHARE_SCALE - scale);
}
function magnitude(value: bigint) {
  return value < 0n ? -value : value;
}
/** Shares at 18 decimals as a quantity at its smallest scale. */
function quantityOf(shares: bigint): Quantity {
  let units = shares;
  let scale = SHARE_SCALE;
  while (scale > 0 && units % 10n === 0n) {
    units /= 10n;
    scale--;
  }
  return { units: units.toString(), scale };
}
function moneyOf(currency: Currency, minor: bigint): Money {
  return {
    code: currency.code,
    scale: currency.scale,
    minor: minor.toString(),
  };
}
function inCurrency(value: Money | null, currency: Currency): bigint | null {
  if (!value || value.code !== currency.code) return null;
  return roundHalfAwayFromZero(
    BigInt(value.minor),
    value.scale,
    currency.scale,
  );
}

/**
 * What a buy cost: its shares at its price, to the cent, plus its fees. With
 * no price, the cash it took, which includes any fees. Null when the record
 * says neither.
 */
function buyCost(record: Activity, currency: Currency): bigint | null {
  const { quantity, price, amount, fees } = record;
  const fee = magnitude(inCurrency(fees, currency) ?? 0n);
  if (price && price.code === currency.code && BigInt(price.units) > 0n) {
    const exact = magnitude(BigInt(quantity.units)) * BigInt(price.units);
    return (
      roundHalfAwayFromZero(
        exact,
        quantity.scale + price.scale,
        currency.scale,
      ) + fee
    );
  }
  const paid = inCurrency(amount, currency);
  return paid === null || paid === 0n ? null : magnitude(paid);
}

/** Takes `shares` from the oldest lots; false when there are not that many. */
function consume(lots: Lot[], shares: bigint): boolean {
  let left = shares;
  while (left > 0n) {
    const oldest = lots[0];
    if (!oldest) return false;
    if (oldest.shares <= left) {
      left -= oldest.shares;
      lots.shift();
      continue;
    }
    // The cost leaves with the shares, rounded, so the rest keeps what is
    // left of it exactly.
    if (oldest.cost !== null) {
      oldest.cost -= divideHalfAwayFromZero(oldest.cost * left, oldest.shares);
    }
    oldest.shares -= left;
    left = 0n;
  }
  return true;
}

/**
 * A split or a stock distribution: `added` shares (negative for a reverse
 * split) spread over the lots by their size, so each keeps its date and its
 * cost. The last lot takes what rounding leaves.
 */
function split(lots: Lot[], added: bigint): boolean {
  const held = lots.reduce((sum, lot) => sum + lot.shares, 0n);
  if (held === 0n || held + added <= 0n) return false;
  let given = 0n;
  lots.forEach((lot, index) => {
    const share =
      index === lots.length - 1 ? added - given : (added * lot.shares) / held;
    given += share;
    lot.shares += share;
  });
  return lots.every(lot => lot.shares > 0n);
}

// Records of one day: what adds shares first, so a sale and a purchase on one
// day never read as a sale of shares not yet held.
function isAddition(record: Activity) {
  const units = BigInt(record.quantity.units);
  return record.type === 'buy' || (record.type === 'transfer' && units > 0n);
}

/**
 * What a position cost, from its account's records of it at the connection
 * the position came from, the oldest first (`recordsOf`). `coverage` is that
 * connection's, and `heldAt` when the position was read.
 *
 * - Every record of it read up to the position's day, and none refused:
 *   otherwise unknown (`activity`).
 * - The shares the records do not explain were held before the first day
 *   read. They are the oldest, so sales take them first; what is left of them
 *   has no cost. With none left the cost is whole.
 * - The records explaining more shares than are held, or selling shares not
 *   held, is unknown (`shares`): never a guess.
 */
export function deriveBasis(
  position: Position,
  records: readonly Activity[],
  coverage: ActivityCoverage | undefined,
  heldAt: string,
  currency: Currency,
  security: Security | undefined,
): DerivedBasis {
  const unknown = (gap: PortfolioBasisGap): DerivedBasis => ({
    source: 'unknown',
    gap,
  });
  if (position.side === 'short') return unknown({ reason: 'short' });
  if (security?.type === 'derivative') return unknown({ reason: 'option' });
  if (!coverage) return unknown({ reason: 'no-history' });
  const heldOn = heldAt.slice(0, 10);
  if (!coversPeriod(coverage, { from: coverage.from, to: heldOn }, heldAt)) {
    return unknown({ reason: 'activity' });
  }
  const read = records
    .filter(({ date }) => date <= heldOn)
    .sort((a, b) =>
      a.date !== b.date
        ? a.date < b.date
          ? -1
          : 1
        : Number(isAddition(b)) - Number(isAddition(a)),
    );

  let explained = 0n;
  for (const record of read) {
    const units = sharesOf(record.quantity);
    if (record.type === 'buy') explained += magnitude(units);
    else if (record.type === 'sell') explained -= magnitude(units);
    else if (record.type === 'transfer') explained += units;
  }
  const held = sharesOf(position.quantity);
  const before = held - explained;
  if (before < 0n) return unknown({ reason: 'shares' });

  const lots: Lot[] =
    before > 0n
      ? [
          {
            shares: before,
            cost: null,
            purchasedOn: null,
            gap: { reason: 'before-history', historyFrom: coverage.from },
          },
        ]
      : [];
  for (const record of read) {
    const { type, subtype, date } = record;
    const units = sharesOf(record.quantity);
    if (subtype !== null && /short|cover/.test(subtype)) {
      return unknown({ reason: 'short' });
    }
    if (type === 'buy') {
      if (units === 0n) {
        if (inCurrency(record.amount, currency) === 0n) continue;
        return unknown({ reason: 'corporate-action', on: date });
      }
      const cost = buyCost(record, currency);
      lots.push({
        shares: magnitude(units),
        cost,
        purchasedOn: date,
        gap: cost === null ? { reason: 'unpriced', on: date } : null,
      });
    } else if (type === 'sell') {
      if (!consume(lots, magnitude(units))) {
        return unknown({ reason: 'shares' });
      }
    } else if (type === 'transfer') {
      if (units === 0n) continue;
      if (subtype !== null && SPLITS.has(subtype)) {
        if (!split(lots, units)) return unknown({ reason: 'shares' });
      } else if (
        (subtype !== null && CORPORATE_ACTIONS.has(subtype)) ||
        isSplitRecord(record)
      ) {
        return unknown({ reason: 'corporate-action', on: date });
      } else if (units > 0n) {
        // Shares moved in from elsewhere: what they cost there is not said.
        lots.push({
          shares: units,
          cost: null,
          purchasedOn: date,
          gap: { reason: 'transfer-in', on: date },
        });
      } else if (!consume(lots, -units)) {
        return unknown({ reason: 'shares' });
      }
    } else if ((type === 'cancel' || type === 'other') && units !== 0n) {
      return unknown({ reason: 'corporate-action', on: date });
    }
    // Cash and fee records (a dividend paid out, an account fee) change no
    // share's cost.
  }

  const remaining = lots.reduce((sum, lot) => sum + lot.shares, 0n);
  if (remaining !== held) return unknown({ reason: 'shares' });
  const derivedLots = lots.map(({ shares, cost, purchasedOn }): DerivedLot => ({
    quantity: quantityOf(shares),
    cost: cost === null ? null : moneyOf(currency, cost),
    purchasedOn,
  }));
  const known = lots.filter(lot => lot.cost !== null);
  const missing = lots.find(lot => lot.cost === null);
  const cost = moneyOf(
    currency,
    known.reduce((sum, lot) => sum + (lot.cost ?? 0n), 0n),
  );
  if (!missing) {
    if (lots.length === 0) return unknown({ reason: 'shares' });
    return {
      source: 'derived',
      cost,
      lots: derivedLots,
      since: lots.reduce(
        (oldest, { purchasedOn }) =>
          purchasedOn !== null && purchasedOn < oldest ? purchasedOn : oldest,
        lots[0].purchasedOn ?? '9999-12-31',
      ),
    };
  }
  const gap = missing.gap ?? { reason: 'shares' };
  if (known.length === 0) return unknown(gap);
  return {
    source: 'partial',
    cost,
    quantity: quantityOf(known.reduce((sum, lot) => sum + lot.shares, 0n)),
    lots: derivedLots,
    gap,
  };
}

/** What the broker's tax lots cost together, when they cover every share. */
function lotsCost(position: Position, currency: Currency): Money | null {
  const { taxLots } = position;
  if (taxLots.length === 0) return null;
  let shares = 0n;
  let cost = 0n;
  for (const lot of taxLots) {
    if (!lot.costBasis || lot.costBasis.code !== currency.code) return null;
    if (lot.costBasis.scale !== currency.scale) return null;
    shares += sharesOf(lot.quantity);
    cost += BigInt(lot.costBasis.minor);
  }
  return shares === sharesOf(position.quantity)
    ? moneyOf(currency, cost)
    : null;
}

export type BasisInputs = {
  /** The account's records, every connection's. */
  activity: readonly Activity[];
  coverage: readonly ActivityCoverage[];
  securities: ReadonlyMap<string, Security>;
  holdingIds: ReadonlyMap<string, string>;
  currency: Currency;
};

function isCash(security: Security | undefined) {
  return security?.type === 'cash' || security?.isCashEquivalent === true;
}

/**
 * The snapshot's positions, each with its cost from its trades where the
 * broker sends none. The broker's figure always wins: the position's own
 * cost, or else its tax lots' when they cover every share. A position whose
 * trades explain every share takes their cost as its `costBasis`; one they
 * explain in part keeps a null cost, with the part in `derived`. `isThis`
 * limits the work to the positions a reader needs.
 */
export function withDerivedBasis(
  snapshot: HoldingSnapshot,
  { activity, coverage, securities, holdingIds, currency }: BasisInputs,
  isThis: (securityId: string) => boolean = () => true,
): BasedPosition[] {
  const records = recordsOf(activity, snapshot.source);
  const covered = coverage.find(
    ({ source }) =>
      source.provider === snapshot.source.provider &&
      source.connectionId === snapshot.source.connectionId,
  );
  const holdingOf = (securityId: string) =>
    holdingIds.get(securityId) ?? securityId;
  return snapshot.positions.map((position): BasedPosition => {
    const security = securities.get(position.securityId);
    if (
      position.costBasis !== null ||
      isCash(security) ||
      !isThis(position.securityId)
    ) {
      return position;
    }
    const fromLots = lotsCost(position, currency);
    if (fromLots) return { ...position, costBasis: fromLots };
    const holding = holdingOf(position.securityId);
    const derived = deriveBasis(
      position,
      records.filter(
        ({ securityId }) =>
          securityId !== null && holdingOf(securityId) === holding,
      ),
      covered,
      snapshot.observedAt,
      currency,
      security,
    );
    return {
      ...position,
      costBasis: derived.source === 'derived' ? derived.cost : null,
      derived,
    };
  });
}
