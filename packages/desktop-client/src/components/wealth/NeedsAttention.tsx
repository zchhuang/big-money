import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import { countWaiting } from '@actual-app/core/shared/wealth/buildAccounts';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import type { WealthSources } from '@actual-app/core/shared/wealth/wealthSources';
import { useQuery } from '@tanstack/react-query';

import {
  connectionStatus,
  lastSuccess,
  needsSignIn,
} from '#components/banksync/connectionStatus';
import { Link } from '#components/common/Link';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';

import { wealthQueries } from './queries';
import { needsAction, withMinus } from './wealthLabels';
import { WealthPanel } from './WealthPanel';

/** A value kept by hand this long without a change is worth another look. */
const OLD_VALUE_DAYS = 60;

type NeedsAttentionProps = {
  accounts: WealthAccount[];
  sources: WealthSources;
  today: string;
  now: number;
};

export function NeedsAttention({
  accounts,
  sources,
  today,
  now,
}: NeedsAttentionProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const format = useFormat();
  const { data: toReview = 0 } = useQuery(wealthQueries.reviewCount());
  const rows: Array<{ key: string; text: ReactNode; action: ReactNode }> = [];

  // One primary button on the page: the first bank to sign in to again.
  let hasPrimary = false;
  for (const connection of sources.connections ?? []) {
    if (!needsAction(connection)) continue;
    const { health, connectionId, institution } = connection;
    const canSignIn = needsSignIn(health.action);
    const isPrimary: boolean = canSignIn && !hasPrimary;
    hasPrimary ||= isPrimary;
    rows.push({
      key: `connection-${connectionId}`,
      text: (
        <View>
          <span>{institution.name ?? t('Bank connection')}</span>
          <span
            style={{
              ...styles.tnum,
              fontSize: 12,
              color: theme.errorText,
            }}
          >
            {connectionStatus(t, health, now).label}
            {health.lastSuccessAt &&
              ` · ${lastSuccess(t, health.lastSuccessAt, now)}`}
          </span>
        </View>
      ),
      action: (
        <Link
          variant="button"
          buttonVariant={isPrimary ? 'primary' : 'normal'}
          to={`/connections?connection=${encodeURIComponent(connectionId)}`}
        >
          {canSignIn ? t('Reconnect') : t('Open')}
        </Link>
      ),
    });
  }

  if (toReview > 0) {
    rows.push({
      key: 'review',
      text: t('{{count}} transactions to review', {
        count: toReview,
        defaultValue_one: '{{count}} transaction to review',
      }),
      action: (
        <Link variant="internal" to="/review">
          <Trans>Review</Trans>
        </Link>
      ),
    });
  }

  for (const { id, name, disagreement } of accounts) {
    if (disagreement === null) continue;
    rows.push({
      key: `disagrees-${id}`,
      text: (
        <PrivacyFilter>
          {t(
            '{{name}} holds {{here}} here. The bank said {{bank}} on {{date}}.',
            {
              name,
              here: withMinus(format(disagreement.here, 'financial')),
              bank: withMinus(format(disagreement.bank, 'financial')),
              date: monthUtils.format(disagreement.readOn, 'MMM d', locale),
            },
          )}{' '}
          {disagreement.counts === 'here'
            ? t('The budget counts.')
            : disagreement.counts === 'bank'
              ? t("The bank's figure counts.")
              : t('Neither counts: the reading is old.')}
        </PrivacyFilter>
      ),
      action: (
        <Link variant="internal" to={`/accounts/${id}`}>
          <Trans>Check</Trans>
        </Link>
      ),
    });
  }

  for (const account of accounts) {
    for (const otherId of account.maybeSameAs) {
      const other = accounts.find(entry => entry.id === otherId);
      // Each names the other: one row for the pair.
      if (!other || account.id > other.id) continue;
      const [first, second] = [account, other].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      rows.push({
        key: `maybe-same-${account.id}-${other.id}`,
        text: t(
          '{{first}} and {{second}} may be one bank account. Both are counted; close one if they are.',
          { first: first.name, second: second.name },
        ),
        action: (
          <Link variant="internal" to={`/accounts/${first.id}`}>
            <Trans>Check</Trans>
          </Link>
        ),
      });
    }
  }

  // One the person keeps out needs nothing; the total still says it is out.
  const unmapped = countWaiting(sources);
  if (unmapped > 0) {
    rows.push({
      key: 'unmapped',
      text: t('{{count}} connected accounts are not in this budget', {
        count: unmapped,
        defaultValue_one: '{{count}} connected account is not in this budget',
      }),
      action: (
        <Link variant="internal" to="/connections">
          <Trans>Connections</Trans>
        </Link>
      ),
    });
  }

  const oldest = monthUtils.subDays(today, OLD_VALUE_DAYS);
  for (const account of accounts) {
    if (
      account.isLinked !== false ||
      account.continuedBy !== null ||
      account.closed ||
      account.class !== 'other' ||
      account.lastChangedOn === null ||
      account.lastChangedOn > oldest
    ) {
      continue;
    }
    rows.push({
      key: `value-${account.id}`,
      text: t('{{name}} last updated {{date}}', {
        name: account.name,
        date: monthUtils.format(account.lastChangedOn, 'MMM d', locale),
      }),
      action: (
        <Link variant="internal" to={`/accounts/${account.id}`}>
          <Trans>Update</Trans>
        </Link>
      ),
    });
  }

  if (rows.length === 0) return null;
  return (
    <WealthPanel title={t('Needs attention')}>
      {rows.map(({ key, text, action }, index) => (
        <View
          key={key}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            minHeight: 28,
            ...(index > 0 && {
              borderTop: `1px solid ${theme.tableBorder}`,
              paddingTop: 8,
            }),
          }}
        >
          {text}
          <span style={{ flexShrink: 0 }}>{action}</span>
        </View>
      ))}
    </WealthPanel>
  );
}
