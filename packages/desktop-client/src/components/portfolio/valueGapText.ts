import type { TFunction } from 'i18next';

import type { ValueGap } from './marketValue';

// Why a holding's value is drawn only from the days it was read (W5.8), so
// the short line says why rather than nothing.

/** A sentence for why the value before the first read is not worked out. */
export function valueGapSentence(t: TFunction, gap: ValueGap): string {
  switch (gap) {
    case 'short':
      return t('A short position is drawn only from the days it was read.');
    case 'no-activity':
      return t(
        'Before the first read, the value needs the trades, and none have been read for an account that holds it.',
      );
    case 'activity-behind':
      return t(
        'Before the first read, the value needs every trade, and trades are not read up to the last holdings read yet.',
      );
    case 'refused':
      return t(
        'Before the first read, the value needs every trade, and one the broker sent could not be read.',
      );
    case 'shares':
      return t(
        "Before the first read, the value needs the shares held each day, and the trades read don't add up to them.",
      );
    case 'no-prices':
      return t('Market data has no closes for the days the trades cover.');
    default: {
      const unknown: never = gap;
      return unknown;
    }
  }
}
