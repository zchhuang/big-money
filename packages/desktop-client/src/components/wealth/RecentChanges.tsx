import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import { useQuery } from '@tanstack/react-query';

import { useLocale } from '#hooks/useLocale';

import { ChangeFigure } from './ChangeFigure';
import { pickRecent } from './pickRecent';
import { RECENT_DAYS, wealthQueries } from './queries';
import type { WealthAccount } from './wealthModel';
import { WealthPanel } from './WealthPanel';

/** The biggest recent rows that changed net worth, newest first. */
export function RecentChanges({ accounts }: { accounts: WealthAccount[] }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { data } = useQuery(wealthQueries.recent());
  if (!data) return null;
  const changes = pickRecent(data, accounts);
  return (
    <WealthPanel
      title={t('Recent changes')}
      action={
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {t('largest in {{count}} days', { count: RECENT_DAYS })}
        </span>
      }
    >
      {changes.length === 0 && (
        <span style={{ color: theme.pageTextSubdued }}>
          <Trans>Nothing has changed lately.</Trans>
        </span>
      )}
      {changes.map(change => {
        const account = accounts.find(entry => entry.id === change.account);
        return (
          <View
            key={change.id}
            style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}
          >
            <span
              style={{
                ...styles.tnum,
                fontFamily: 'var(--font-family-figure)',
                fontSize: 12,
                color: theme.pageTextSubdued,
                width: 48,
                flexShrink: 0,
              }}
            >
              {monthUtils.format(change.date, 'MMM d', locale)}
            </span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {[change.payee || change.notes, account?.name]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <ChangeFigure amount={change.amount} />
          </View>
        );
      })}
    </WealthPanel>
  );
}
