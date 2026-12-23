import type { TFunction } from 'i18next';

import type { HoldingRow } from './holdingRows';

/** What a holding is called where there is room for one name. */
export function holdingLabel(t: TFunction, row: HoldingRow): string {
  if (row.kind === 'cash') return t('Cash');
  return row.ticker ?? row.name ?? t('Unnamed holding');
}
