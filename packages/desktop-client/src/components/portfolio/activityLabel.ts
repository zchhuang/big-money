import type { PortfolioActivity } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

/** What happened, in a word or two; the broker's own word when it is rare. */
export function activityLabel(
  t: TFunction,
  { type, subtype }: Pick<PortfolioActivity, 'type' | 'subtype'>,
): string {
  if (type === 'buy' || type === 'sell') {
    switch (subtype) {
      case 'contribution':
        return t('Bought with a contribution');
      case 'distribution':
        return t('Sold for a withdrawal');
      case 'dividend reinvestment':
      case 'interest reinvestment':
        return t('Reinvested');
      default:
        return type === 'buy' ? t('Buy') : t('Sell');
    }
  }
  switch (subtype) {
    case 'deposit':
      return t('Deposit');
    case 'withdrawal':
      return t('Withdrawal');
    case 'contribution':
      return t('Contribution');
    case 'distribution':
      return t('Distribution');
    case 'dividend':
    case 'qualified dividend':
    case 'non-qualified dividend':
      return t('Dividend');
    case 'interest':
      return t('Interest');
    case 'split':
      return t('Split');
    case 'transfer':
      return t('Transfer');
    case null:
      break;
    default:
      return subtype.charAt(0).toUpperCase() + subtype.slice(1);
  }
  switch (type) {
    case 'fee':
      return t('Fee');
    case 'transfer':
      return t('Transfer');
    case 'cancel':
      return t('Canceled');
    case 'cash':
      return t('Cash');
    default:
      return t('Other');
  }
}

/** Money the holdings earned, not moved: it reads as a gain. */
export function isEarned({
  type,
  subtype,
}: Pick<PortfolioActivity, 'type' | 'subtype'>): boolean {
  return (
    type === 'cash' &&
    subtype !== null &&
    /\b(dividend|interest)$/.test(subtype)
  );
}
