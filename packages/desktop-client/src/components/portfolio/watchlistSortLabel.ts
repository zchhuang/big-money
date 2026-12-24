import type { TFunction } from 'i18next';

import type { WatchlistSortKey } from './watchlistRows';

/** A column's name, over the table and in the phone's sort list. */
export function watchlistSortLabel(t: TFunction, key: WatchlistSortKey) {
  switch (key) {
    case 'symbol':
      return t('Ticker');
    case 'price':
      return t('Price');
    case 'day':
      return t('Day change');
    case 'target':
      return t('To target');
    case 'held':
      return t('Held');
    case 'note':
      return t('Note');
    default:
      return t('Order added');
  }
}
