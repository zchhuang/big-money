import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import type { WealthSources } from '@actual-app/core/shared/wealth/wealthSources';

import { accountFreshness } from '#components/wealth/wealthLabels';

type AccountDetailProps = {
  account: WealthAccount;
  sources: WealthSources;
  now: number;
  /** Only what is out of the ordinary. */
  isBrief?: boolean;
};

/** Where an account's balance comes from, and how old it is. */
export function AccountDetail({
  account,
  sources,
  now,
  isBrief = false,
}: AccountDetailProps) {
  const { t } = useTranslation();
  const freshness = account.isLinked
    ? accountFreshness(t, account.id, sources, now)
    : null;

  let label =
    freshness && (freshness.isProblem || !isBrief) ? freshness.label : null;
  if (account.closed) {
    label = t('closed');
  } else if (account.continuedBy) {
    label = t('counts as {{account}}', { account: account.continuedBy.name });
  } else if (account.isLinked === false && !isBrief) {
    label = t('by hand');
  }

  return (
    <>
      <span
        style={{
          color: freshness?.isProblem
            ? theme.errorText
            : theme.sidebarTextSubdued,
        }}
      >
        {label}
      </span>
      {account.isPartial && ` · ${t('partial')}`}
    </>
  );
}
