import type { PortfolioMoney } from '@actual-app/core/types/models';

import { useFormat } from '#hooks/useFormat';

import { formatMoney } from './portfolioFigures';

export type PortfolioCurrency = { code: string; scale: number };
export type MoneyFormat = (
  amount: bigint | PortfolioMoney,
  options?: { signed?: boolean; whole?: boolean },
) => string;

/** Formats one currency's amounts; `bareCode` is as `formatMoney`'s. */
export function usePortfolioMoney(
  currency: PortfolioCurrency,
  bareCode: string | null,
): MoneyFormat {
  const format = useFormat();
  return (amount, options) =>
    formatMoney(
      typeof amount === 'bigint'
        ? { ...currency, minor: amount.toString() }
        : amount,
      format,
      { ...options, bareCode },
    );
}
