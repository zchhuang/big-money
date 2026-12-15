import * as monthUtils from '@actual-app/core/shared/months';
import type {
  PortfolioLot,
  PortfolioPrice,
  PortfolioQuantity,
} from '@actual-app/core/types/models';

import { addQuantities, addUp, averageOf } from './holdingRows';
import type { Sum } from './holdingRows';
import type { PortfolioCurrency } from './usePortfolioMoney';

// The tax lots' figures (W5.1). Pure.

export type LotFigures = {
  value: Sum;
  cost: Sum;
  gain: Sum;
  /** Null for shares owned and shares owed together: not one number. */
  quantity: PortfolioQuantity | null;
  costEach: PortfolioPrice | null;
};

/** Lots added up; one lot's own figures when there is one. */
export function lotFigures(
  lots: readonly PortfolioLot[],
  currency: PortfolioCurrency,
): LotFigures {
  const isMixed = new Set(lots.map(({ side }) => side)).size > 1;
  const sum = (key: 'value' | 'cost' | 'unrealizedGain') =>
    addUp(
      lots.map(lot =>
        // As in the holdings' totals: a short's cost is not money put in.
        lot[key] === null || (key === 'cost' && isMixed && lot.side === 'short')
          ? null
          : BigInt(lot[key].minor),
      ),
    );
  const cost = sum('cost');
  const quantity = isMixed
    ? null
    : addQuantities(lots.map(entry => entry.quantity));
  return {
    value: sum('value'),
    cost,
    gain: sum('unrealizedGain'),
    quantity,
    costEach: quantity && averageOf(cost, quantity, currency),
  };
}

/** Whole months from one day to another; a month counts once it is complete. */
export function wholeMonths(from: string, to: string): number {
  const months = monthUtils.differenceInCalendarMonths(to, from);
  return Math.max(to.slice(8) < from.slice(8) ? months - 1 : months, 0);
}
