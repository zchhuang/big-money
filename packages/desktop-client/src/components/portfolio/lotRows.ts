import * as monthUtils from '@actual-app/core/shared/months';
import type {
  PortfolioLot,
  PortfolioPrice,
} from '@actual-app/core/types/models';

import { addUp, averageOf } from './holdingRows';
import type { Sum } from './holdingRows';
import type { PortfolioCurrency } from './usePortfolioMoney';

// The tax lots' figures (W5.1). Pure.

export type LotFigures = {
  value: Sum;
  cost: Sum;
  gain: Sum;
  costEach: PortfolioPrice | null;
};

/** Lots added up; one lot's own figures when there is one. */
export function lotFigures(
  lots: readonly PortfolioLot[],
  currency: PortfolioCurrency,
): LotFigures {
  const sum = (key: 'value' | 'cost' | 'unrealizedGain') =>
    addUp(lots.map(lot => (lot[key] === null ? null : BigInt(lot[key].minor))));
  const cost = sum('cost');
  const scale = Math.max(...lots.map(({ quantity }) => quantity.scale));
  const units = lots.reduce(
    (total, { quantity }) =>
      total + BigInt(quantity.units) * 10n ** BigInt(scale - quantity.scale),
    0n,
  );
  return {
    value: sum('value'),
    cost,
    gain: sum('unrealizedGain'),
    costEach: averageOf(cost, { units: units.toString(), scale }, currency),
  };
}

/** Whole months from one day to another; a month counts once it is complete. */
export function wholeMonths(from: string, to: string): number {
  const months = monthUtils.differenceInCalendarMonths(to, from);
  return Math.max(to.slice(8) < from.slice(8) ? months - 1 : months, 0);
}
