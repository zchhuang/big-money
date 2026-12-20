import type { PortfolioBasisGap } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

// Words for where a holding's cost comes from, or why it is not known (W5.3),
// so a cost says why rather than a bare "unknown".

type FormatDay = (date: string) => string;

/** A sentence for why a cost is unknown, or unknown for some shares. */
export function basisGapSentence(
  t: TFunction,
  gap: PortfolioBasisGap,
  formatDay: FormatDay,
  formatMonth: FormatDay,
): string {
  switch (gap.reason) {
    case 'before-history':
      return t(
        "Bought before {{month}}, where Big Money's trade history starts",
        {
          month: formatMonth(gap.historyFrom),
        },
      );
    case 'no-history':
      return t('The broker sends no cost, and no trades have been read');
    case 'activity':
      return t('Trades are not read up to these holdings yet');
    case 'shares':
      return t("The trades read don't add up to the shares held");
    case 'transfer-in':
      return t('Shares moved in on {{date}} without their cost', {
        date: formatDay(gap.on),
      });
    case 'unpriced':
      return t('Shares bought on {{date}} without a price', {
        date: formatDay(gap.on),
      });
    case 'corporate-action':
      return t('A corporate action on {{date}} is not worked out yet', {
        date: formatDay(gap.on),
      });
    case 'short':
      return t('Not worked out for a short position');
    default:
      return t('Not worked out for options');
  }
}
