import type { MarketAssetType } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

/** A market-data kind as the screens name it. */
export function assetTypeLabel(
  t: TFunction,
  assetType: MarketAssetType | null,
): string | null {
  switch (assetType) {
    case 'stock':
      return t('Stock');
    case 'etf':
      return t('ETF');
    case 'mutual-fund':
      return t('Mutual fund');
    default:
      return null;
  }
}
