import type { Currency } from '#financial/models';

import { isInternalTransfer } from './checkpoints';
import type { Activity, ActivityCoverage, Security } from './models';
import { roundHalfAwayFromZero } from './valuation';

// Money a person put into or took out of an investment account (W5.1), told
// apart from what the market did. Pure.

const MOVED = new Set([
  'contribution',
  'deposit',
  'distribution',
  'request',
  'send',
  'transfer',
  'withdrawal',
]);
// What an account earns or is charged: the market's side.
const EARNED_OR_CHARGED = new Set([
  'account fee',
  'dividend',
  'interest',
  'interest receivable',
  'legal fee',
  'long-term capital gain',
  'management fee',
  'margin expense',
  'miscellaneous fee',
  'non-qualified dividend',
  'non-resident tax',
  'qualified dividend',
  'return of principal',
  'short-term capital gain',
  'tax',
  'tax withheld',
  'transfer fee',
  'trust fee',
  'unqualified gain',
]);
function cents(minor: bigint, scale: number, currency: Currency) {
  return roundHalfAwayFromZero(minor, scale, currency.scale);
}

/**
 * What one activity record put in (positive) or took out, in the currency's
 * minor units: 0 for a trade, a dividend, interest, a fee or a tax. Null when
 * the source does not say which it was, or what it was worth.
 */
export function moneyMoved(
  record: Activity,
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
): bigint | null {
  const { type, subtype, amount, quantity, price, securityId } = record;
  const isCash = () => {
    if (securityId === null) return true;
    const security = securities.get(securityId);
    return security?.type === 'cash' || security?.isCashEquivalent === true;
  };
  const paid = () =>
    amount.code === currency.code
      ? cents(BigInt(amount.minor), amount.scale, currency)
      : null;
  const size = (value: bigint | null) =>
    value !== null && value < 0n ? -value : value;

  switch (type) {
    // A contribution can buy shares directly, as in a 401(k): no cash line
    // reports it. A distribution is the same the other way.
    case 'buy':
      return subtype === 'contribution' ? size(paid()) : 0n;
    case 'sell': {
      if (subtype !== 'distribution') return 0n;
      const value = size(paid());
      return value === null ? null : -value;
    }
    case 'cash':
      if (subtype === null) return null;
      if (EARNED_OR_CHARGED.has(subtype)) return 0n;
      return MOVED.has(subtype) ? paid() : null;
    case 'fee':
      return 0n;
    case 'transfer': {
      if (isInternalTransfer(record)) return 0n;
      // An "adjustment" does not say what it corrected.
      if (subtype !== null && !MOVED.has(subtype)) return null;
      const units = BigInt(quantity.units);
      if (isCash()) {
        if (amount.minor !== '0' || units === 0n) return paid();
      } else if (units === 0n) {
        return null;
      }
      // Shares moved in or out: what they were worth, signed by the quantity.
      // Plaid sends 0 for a price it does not know.
      if (price && price.units !== '0') {
        return price.code === currency.code
          ? cents(
              units * BigInt(price.units),
              quantity.scale + price.scale,
              currency,
            )
          : null;
      }
      const value = amount.minor === '0' ? null : size(paid());
      return value !== null && units < 0n ? -value : value;
    }
    default:
      return null;
  }
}

/**
 * Whether the connection's activity answers for every day of `from`..`to`,
 * up to what was held at `heldAt`: it was read for all of them, with no
 * record of those days refused (or of a day nobody knows), and not before the
 * holdings were. Holdings are read more
 * often than activity, so they can show what no activity read has seen yet.
 */
export function coversPeriod(
  coverage: ActivityCoverage | undefined,
  { from, to }: { from: string; to: string },
  heldAt: string,
): coverage is ActivityCoverage {
  return (
    coverage !== undefined &&
    coverage.refusedOn.every(
      date => date !== null && (date < from || date > to),
    ) &&
    coverage.from <= from &&
    coverage.to >= to &&
    Date.parse(coverage.readAt) >= Date.parse(heldAt)
  );
}

/**
 * One connection's records of an account, oldest first. A record its source
 * no longer reports is left out.
 */
export function recordsOf(
  activity: readonly Activity[],
  { provider, connectionId }: ActivityCoverage['source'],
): Activity[] {
  return activity
    .filter(
      ({ missing, source }) =>
        !missing &&
        source.provider === provider &&
        source.connectionId === connectionId,
    )
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The records dated after `after`, up to and with `upTo`; oldest first. */
export function datedBetween(
  records: readonly Activity[],
  after: string,
  upTo: string,
): Activity[] {
  const firstAfter = (date: string) => {
    let low = 0;
    let high = records.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (records[middle].date > date) high = middle;
      else low = middle + 1;
    }
    return low;
  };
  return records.slice(firstAfter(after), firstAfter(upTo));
}

/** The net money these records put in; null when one does not say. */
export function moneyAdded(
  records: readonly Activity[],
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
): bigint | null {
  let added = 0n;
  for (const record of records) {
    const moved = moneyMoved(record, securities, currency);
    if (moved === null) return null;
    added += moved;
  }
  return added;
}
