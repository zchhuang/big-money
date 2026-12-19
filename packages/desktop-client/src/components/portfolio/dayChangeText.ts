import type { PortfolioDayChangeGap } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import type { Figures, HoldingRow } from './holdingRows';

// Words for a day change that is not known, or not for one day, so a
// holding says why rather than a bare "unknown" (W5.1).

type FormatDay = (date: string) => string;

/**
 * A short reason for a holding's table cell or list line. Undefined when
 * there is none to give, for the plain "unknown".
 */
export function dayUnknownLabel(
  t: TFunction,
  figures: Figures & Partial<Pick<HoldingRow, 'dayGap' | 'pricedOn'>>,
  day: string | null,
  formatDay: FormatDay,
): string | undefined {
  const { waiting, day: sum, dayGap, pricedOn } = figures;
  if (sum.value !== null || sum.missing === 0) return undefined;
  if (waiting > 0 && waiting === sum.missing) {
    return pricedOn
      ? t('no price since {{date}}', { date: formatDay(pricedOn) })
      : t('not yet');
  }
  if (!dayGap) return undefined;
  if (dayGap.reason === 'first-close') {
    return pricedOn === null || pricedOn === undefined || pricedOn === day
      ? t('new today')
      : t('new {{date}}', { date: formatDay(pricedOn) });
  }
  return gapLabel(t, dayGap);
}

function gapLabel(t: TFunction, gap: PortfolioDayChangeGap): string {
  switch (gap.reason) {
    case 'no-price':
      return t('no price');
    case 'no-price-date':
      return t('no price date');
    case 'activity':
      return t('activity not read');
    case 'shares':
      return t('shares changed');
    case 'split':
      return t('split');
    default:
      return t('new');
  }
}

/** Why a holding's day change is not known, as a sentence for its page. */
export function dayUnknownSentence(
  t: TFunction,
  gap: PortfolioDayChangeGap | null,
  formatDay: FormatDay,
): string {
  switch (gap?.reason) {
    case 'first-close':
      return gap.firstClose
        ? t(
            'New: the first close kept is from {{date}}. The change shows from the next trading day.',
            { date: formatDay(gap.firstClose) },
          )
        : t('New: no close is kept yet to compare with.');
    case 'no-price':
      return t('No price was read for it.');
    case 'no-price-date':
      return t('Its price came without a date, so the day is not known.');
    case 'activity':
      return t('Waiting for its activity to be read for these days.');
    case 'shares':
      return t('Its share count changed with no record that explains it.');
    case 'split':
      return t('A split was reported, or the price moved by about its size.');
    default:
      return t('Waiting for prices and activity.');
  }
}

/** For a change from an older close than the trading day before. */
export function sinceLabel(
  t: TFunction,
  since: string,
  formatDay: FormatDay,
): string {
  return t('since {{date}}', { date: formatDay(since) });
}
