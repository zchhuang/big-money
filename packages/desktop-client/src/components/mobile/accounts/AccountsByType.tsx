import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgExpandArrow } from '@actual-app/components/icons/v0';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { AccountEntity } from '@actual-app/core/types/models';

import {
  listAccountTypes,
  totalOf,
} from '#components/accounts/list/accountListModel';
import { useAccountsWealth } from '#components/accounts/list/accountsWealth';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { useSavedOrder } from '#components/reorder/useSavedOrder';
import { TotalFigure } from '#components/wealth/TotalFigure';
import { useNow } from '#components/wealth/useNow';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { WealthFailures } from '#components/wealth/WealthFailures';
import { classLabel } from '#components/wealth/wealthLabels';
import { useLocalPref } from '#hooks/useLocalPref';
import { useReviewSummary } from '#hooks/useReviewSummary';

import { AccountRows } from './AccountRows';
import { AccountsHeading } from './AccountsHeading';
import { ALL_ACCOUNTS_ID } from './allAccountsId';

/** The account list of the desktop, one full-width row to an account. */
export function AccountsByType({ accounts }: { accounts: AccountEntity[] }) {
  const { t } = useTranslation();
  const wealth = useAccountsWealth();
  const now = useNow();
  const toReview = useReviewSummary()?.countByAccount;
  const [showsClosed, setShowsClosed] = useLocalPref('ui.showClosedAccounts');

  const ready = wealth?.kind === 'ready' ? wealth : null;
  const known = ready?.accounts ?? [];
  // Dragged into on a computer.
  const [typeOrder] = useSavedOrder('accounts-type-order');
  const { types, closed } = listAccountTypes(accounts, [], known, typeOrder);

  function renderRows(label: string, members: AccountEntity[]) {
    return (
      <AccountRows
        key={label}
        label={label}
        accounts={members}
        known={known}
        sources={ready?.sources}
        now={now}
        toReview={toReview}
      />
    );
  }

  return (
    <View
      data-testid="account-list"
      aria-label={t('Account list')}
      role="region"
      style={{ paddingBottom: MOBILE_NAV_HEIGHT + spacing.lg }}
    >
      <AccountsHeading
        to={`/accounts/${ALL_ACCOUNTS_ID}`}
        label={t('All accounts')}
        figure={ready && <TotalFigure total={totalOf(known)} />}
      />
      {ready && ready.sources.failures.length > 0 && (
        <View style={{ padding: `0 ${spacing.lg}px` }}>
          <WealthFailures sources={ready.sources} retry={ready.retry} />
        </View>
      )}
      {types.map(entry => {
        const label = classLabel(t, entry.class);
        const members = entry.buckets.flatMap(bucket => bucket.accounts);
        return (
          <View key={entry.class}>
            <AccountsHeading
              to={`/accounts/${entry.class}`}
              label={label}
              figure={<TotalFigure total={entry.total} />}
            />
            {renderRows(label, members)}
          </View>
        );
      })}
      {/* A private company's stock, kept by hand: grants and vesting. */}
      <AccountsHeading
        to="/accounts/equity"
        label={t('Equity')}
        figure={null}
      />
      {wealth?.kind === 'failed' && (
        <>
          <View style={{ padding: `0 ${spacing.lg}px ${spacing.md}px` }}>
            <WealthAlert onRetry={wealth.retry}>
              <Trans>The balances could not be loaded.</Trans>
            </WealthAlert>
          </View>
          {renderRows(
            t('Accounts'),
            accounts.filter(account => !account.closed),
          )}
        </>
      )}
      {ready && closed.length > 0 && (
        <View style={{ marginTop: spacing.lg }}>
          <Button
            variant="bare"
            aria-expanded={!!showsClosed}
            onPress={() => setShowsClosed(!showsClosed)}
            style={{
              justifyContent: 'flex-start',
              gap: spacing.sm,
              minHeight: styles.mobileMinHeight,
              padding: `0 ${spacing.lg}px`,
              borderRadius: 0,
              fontSize: 15,
              color: theme.pageTextSubdued,
            }}
          >
            <span>
              <Trans>Closed</Trans>
            </span>
            <span style={styles.tnum}>{closed.length}</span>
            <SvgExpandArrow
              width={8}
              height={8}
              style={{ transform: showsClosed ? undefined : 'rotate(-90deg)' }}
            />
          </Button>
          {showsClosed && renderRows(t('Closed accounts'), closed)}
        </View>
      )}
    </View>
  );
}
