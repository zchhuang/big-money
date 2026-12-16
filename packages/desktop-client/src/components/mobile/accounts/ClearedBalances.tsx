import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

import { Figure } from '#components/accounts/Figure';
import { useSheetValue } from '#hooks/useSheetValue';
import * as bindings from '#spreadsheet/bindings';

type ClearedBalancesProps = {
  accountId: string;
  /** Also when nothing waits to clear. */
  isAlwaysShown: boolean;
};

/** How much of a balance has cleared, and how much has not. */
export function ClearedBalances({
  accountId,
  isAlwaysShown,
}: ClearedBalancesProps) {
  const { t } = useTranslation();
  const cleared = useSheetValue<'account', 'balanceCleared'>(
    bindings.accountBalanceCleared(accountId),
  );
  const uncleared = useSheetValue<'account', 'balanceUncleared'>(
    bindings.accountBalanceUncleared(accountId),
  );
  if (cleared === null || (!uncleared && !isAlwaysShown)) return null;
  return (
    <span
      data-testid="cleared-balances"
      style={{ display: 'flex', gap: 12, color: theme.pageTextSubdued }}
    >
      <Figure label={t('cleared')} value={cleared} isBalance />
      <Figure label={t('uncleared')} value={uncleared ?? 0} isBalance />
    </span>
  );
}
