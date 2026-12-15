import type { PortfolioReconciliation } from '@actual-app/core/types/models';

import type { AccountBalance, Money } from '#financial/models';

// The value check against the broker (W5.1; W5 plan, section 4). Pure.
// Quantity, cash and basis roll-forwards need activity and lots, and come
// with W5.2 and W5.3.

type Valued = {
  /** Null when no holding's value is known. */
  total: Money | null;
  holdings: number;
  unknownValues: number;
  holdingBreaks: number;
};

/**
 * The broker's account total, and whether it was read in the same batch as
 * the holdings it is checked with. Its `asOf` is the institution's own time
 * (a Friday close read on Monday is still Friday's), so it is shown, not
 * compared.
 */
export type BrokerTotal = AccountBalance & { readWithHoldings: boolean };

/**
 * Not checked against a total read apart from the holdings.
 * Reconciled when the account's total is within one minor unit (a cent) per
 * holding of the broker's account total, and no holding's value is more
 * than one minor unit off the broker's own value for it.
 */
export function reconcileValue(
  valued: Valued,
  broker: BrokerTotal | undefined,
): PortfolioReconciliation {
  if (!broker) return { status: 'not-checked', reason: 'no-broker-total' };
  if (!broker.readWithHoldings) {
    return {
      status: 'not-checked',
      reason: 'broker-total-stale',
      brokerAsOf: broker.asOf,
    };
  }
  const { total } = valued;
  // No value known: nothing to compare.
  if (total === null) {
    return { status: 'not-checked', reason: 'values-unknown' };
  }
  if (
    broker.current.code !== total.code ||
    broker.current.scale !== total.scale
  ) {
    return { status: 'not-checked', reason: 'currency-mismatch' };
  }
  // An unknown value would read as a break that is not one.
  if (valued.unknownValues > 0) {
    return { status: 'not-checked', reason: 'values-unknown' };
  }
  const difference = BigInt(total.minor) - BigInt(broker.current.minor);
  const tolerance = BigInt(valued.holdings);
  const within = difference <= tolerance && difference >= -tolerance;
  const at = (minor: bigint): Money => ({
    code: total.code,
    scale: total.scale,
    minor: minor.toString(),
  });
  return {
    status:
      within && valued.holdingBreaks === 0 ? 'reconciled' : 'unreconciled',
    brokerTotal: broker.current,
    brokerAsOf: broker.asOf,
    difference: at(difference),
    tolerance: at(tolerance),
    holdingBreaks: valued.holdingBreaks,
  };
}
