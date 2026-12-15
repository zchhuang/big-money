import type { Currency } from '#financial/models';

import { addedByRecords, isInternalTransfer } from './explanation';
import type { HoldingsChange } from './explanation';
import type { Activity, ActivityCoverage, Security } from './models';
import { dayAfter } from './trading-days';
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
 * The net money put in after `after`, up to and with `upTo`, by the records
 * of the connection `coverage` belongs to. Null when that connection's
 * activity does not cover those days up to `heldAt`, when the later holdings
 * were read, or one record cannot be told apart. A record its source no
 * longer reports is left out.
 *
 * The records must also account for `change`, what the two reads show moved:
 * a deposit the broker has not posted would otherwise read as a gain. When
 * those of the days between do not, ones dated a few days off may (see
 * `addedByRecords`), and the money counts in the step its cash moved. Null when
 * no set of them does, or two sets disagree.
 *
 * `isFirstStep`: `after` is the account's first day. Money moved on that day
 * came before or after its first value was read, and no earlier step counts
 * it, so it makes the step unknown.
 */
export function moneyAdded(
  activity: readonly Activity[],
  coverage: ActivityCoverage | undefined,
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
  {
    after,
    upTo,
    heldAt,
    isFirstStep,
    change,
  }: {
    after: string;
    upTo: string;
    heldAt: string;
    isFirstStep: boolean;
    change: HoldingsChange;
  },
): bigint | null {
  const from = isFirstStep ? after : dayAfter(after);
  if (!coversPeriod(coverage, { from, to: upTo }, heldAt)) return null;
  const { provider, connectionId } = coverage.source;
  const records = activity.filter(
    ({ missing, source }) =>
      !missing &&
      source.provider === provider &&
      source.connectionId === connectionId,
  );
  for (const record of records) {
    if (record.date < from || record.date > upTo) continue;
    const moved = moneyMoved(record, securities, currency);
    if (moved === null || (record.date === after && moved !== 0n)) return null;
  }
  return addedByRecords(
    records,
    { after, upTo },
    change,
    securities,
    currency,
    record => moneyMoved(record, securities, currency),
  );
}
