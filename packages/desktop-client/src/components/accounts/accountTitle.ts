import { isWealthClass } from '@actual-app/core/shared/wealth/wealthModel';
import type { AccountEntity } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import { classLabel } from '#components/wealth/wealthLabels';

/**
 * What an account page is called: by the link that opened it, by its account,
 * or by its view of several. Null for an address that names nothing.
 */
export function accountTitle(
  t: TFunction,
  view: string | undefined,
  account: AccountEntity | undefined,
  filterName?: string,
): string | null {
  if (filterName) return filterName;
  if (account) return account.name;
  switch (view) {
    case undefined:
      return t('All Accounts');
    case 'onbudget':
      return t('On Budget Accounts');
    case 'offbudget':
      return t('Off Budget Accounts');
    case 'uncategorized':
      return t('Uncategorized');
    case 'closed':
      return t('Closed Accounts');
    default:
      return isWealthClass(view) ? classLabel(t, view) : null;
  }
}
