import type { TFunction } from 'i18next';

import type { SortKey } from './holdingRows';

/** A column's name, over the table and in the phone's sort list. */
export function sortLabel(t: TFunction, key: SortKey): string {
  switch (key) {
    case 'custom':
      return t('My order');
    case 'name':
      return t('Holding');
    case 'quantity':
      return t('Quantity');
    case 'price':
      return t('Price');
    case 'day':
      return t('Day change');
    case 'dayPercent':
      return t('Day %');
    case 'move':
      return t('Biggest move');
    case 'averageCost':
      return t('Avg cost');
    case 'cost':
      return t('Total cost');
    case 'gain':
      return t('Gain');
    case 'gainPercent':
      return t('Gain %');
    default:
      return t('Value');
  }
}
