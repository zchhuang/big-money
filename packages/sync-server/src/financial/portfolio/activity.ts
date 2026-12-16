import type { PortfolioActivity } from '@actual-app/core/types/models';

import type { Currency } from '#financial/models';

import type { Activity, Security } from './models';
import { roundHalfAwayFromZero } from './valuation';

/**
 * Activity records as the screens list them (W5.1), the newest first. Each
 * names its holding. A record its source no longer reports is left out, as it
 * is from the money added. Pure.
 */
export function activityList(
  activity: readonly Activity[],
  securities: ReadonlyMap<string, Security>,
  holdingIds: ReadonlyMap<string, string>,
  currency: Currency,
): PortfolioActivity[] {
  return activity
    .filter(({ missing }) => !missing)
    .map((record): PortfolioActivity => {
      const security =
        record.securityId === null
          ? undefined
          : securities.get(record.securityId);
      const { amount } = record;
      return {
        id: record.id,
        accountId: record.accountId,
        date: record.date,
        type: record.type,
        subtype: record.subtype,
        holdingId:
          record.securityId === null
            ? null
            : (holdingIds.get(record.securityId) ?? record.securityId),
        ticker: security?.ticker ?? null,
        name: security?.name ?? null,
        isCash:
          security?.type === 'cash' || security?.isCashEquivalent === true,
        quantity: record.quantity,
        price: record.price,
        // Digits past the cent are the source's; the screens show cents.
        amount:
          amount.code === currency.code
            ? {
                ...currency,
                minor: roundHalfAwayFromZero(
                  BigInt(amount.minor),
                  amount.scale,
                  currency.scale,
                ).toString(),
              }
            : amount,
      };
    })
    .reverse();
}
