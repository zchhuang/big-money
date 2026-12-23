import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { WealthClass } from '@actual-app/core/shared/wealth/wealthModel';
import type { AccountEntity } from '@actual-app/core/types/models';
import { css } from '@emotion/css';

import { DropLine } from '#components/reorder/DropLine';
import { Grip } from '#components/reorder/Grip';
import {
  REORDER_ROOT,
  reorderItem,
  useReorder,
} from '#components/reorder/useReorder';
import { useSavedOrder } from '#components/reorder/useSavedOrder';
import { AccountTree } from '#components/sidebar/redesign/AccountTree';
import { ClosedSection } from '#components/sidebar/redesign/ClosedSection';
import type { GroupBucket } from '#components/sidebar/redesign/useSidebarAccountTree';
import { TotalFigure } from '#components/wealth/TotalFigure';
import { useNow } from '#components/wealth/useNow';
import type { WealthState } from '#components/wealth/useWealth';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { WealthFailures } from '#components/wealth/WealthFailures';
import { classLabel } from '#components/wealth/wealthLabels';
import { useAccountGroups } from '#hooks/useAccountGroups';
import { useAccounts } from '#hooks/useAccounts';
import { useLocalPref } from '#hooks/useLocalPref';
import { useReviewSummary } from '#hooks/useReviewSummary';
import { replaceModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

import { AccountDetail } from './AccountDetail';
import { AccountListLink } from './AccountListLink';
import { accountsInView, listAccountTypes, totalOf } from './accountListModel';
import { ToReview } from './ToReview';

const LIST_WIDTH = 300;

// Only the heading shows the type's grip, not its accounts' rows.
const headingClass = css({
  position: 'relative',
  '&:hover > button': { opacity: 1 },
});

const groupKey = (bucket: GroupBucket, entry: WealthClass) =>
  `group-${bucket.group?.id}-${entry}`;

/** Every account by type, as Wealth counts them. */
export function AccountList({ wealth }: { wealth: WealthState }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const { data: accounts = [] } = useAccounts();
  const { data: groups = [] } = useAccountGroups();
  const [openState = {}, setOpenState] = useLocalPref(
    'sidebar.accountsOpenState',
  );
  const now = useNow();
  const toReview = useReviewSummary()?.countByAccount;

  const [typeOrder, setTypeOrder] = useSavedOrder('accounts-type-order');
  const known = wealth.kind === 'ready' ? wealth.accounts : [];
  const { types, closed } = listAccountTypes(
    accounts,
    groups,
    known,
    typeOrder,
  );
  const reorder = useReorder([types.map(entry => entry.class)], setTypeOrder);
  const byId = new Map(known.map(account => [account.id, account]));

  function isOpen(key: string) {
    return openState[key] ?? key !== 'closed';
  }
  function toggle(key: string) {
    setOpenState({ ...openState, [key]: !isOpen(key) });
  }

  function renderView(view: string | undefined) {
    return (
      wealth.kind === 'ready' && (
        <TotalFigure total={totalOf(accountsInView(view, accounts, known))} />
      )
    );
  }
  function renderFigure(members: AccountEntity[], account?: AccountEntity) {
    return (
      <>
        <TotalFigure
          total={totalOf(members.flatMap(({ id }) => byId.get(id) ?? []))}
        />
        {account && <ToReview count={toReview?.[account.id]} />}
      </>
    );
  }
  function renderDetail({ id }: AccountEntity) {
    const account = byId.get(id);
    return (
      account &&
      wealth.kind === 'ready' && (
        <AccountDetail account={account} sources={wealth.sources} now={now} />
      )
    );
  }

  const sides = [
    { view: 'onbudget', label: t('On budget'), side: 0 },
    { view: 'offbudget', label: t('Off budget'), side: 1 },
  ].filter(({ side }) =>
    accounts.some(account => !account.closed && account.offbudget === side),
  );

  return (
    <View
      role="navigation"
      aria-label={t('Accounts')}
      data-testid="account-list"
      style={{
        width: LIST_WIDTH,
        flexShrink: 0,
        minHeight: 0,
        paddingTop: 36,
        color: theme.sidebarItemText,
        backgroundColor: theme.sidebarBackground,
        borderRight: `1px solid ${theme.sidebarBorder}`,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
          padding: `0 ${spacing.md}px ${spacing.sm}px`,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
          <Trans>Accounts</Trans>
        </h2>
        <Button
          aria-label={t('Add account')}
          onPress={() =>
            dispatch(replaceModal({ modal: { name: 'add-account' } }))
          }
        >
          <Trans>Add</Trans>
        </Button>
      </View>
      <View
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          padding: `0 ${spacing.xs}px ${spacing.md}px`,
        }}
      >
        <View {...REORDER_ROOT} style={{ flexShrink: 0 }}>
          <AccountListLink
            to="/accounts"
            label={t('All accounts')}
            figure={renderView(undefined)}
            testId="sidebar-all-accounts-balance"
            isHeading
          />
          {sides.map(({ view, label }) => (
            <AccountListLink
              key={view}
              to={`/accounts/${view}`}
              label={label}
              figure={renderView(view)}
              testId={
                view === 'onbudget'
                  ? 'sidebar-on-budget-balance'
                  : 'sidebar-off-budget-balance'
              }
            />
          ))}
          {/* A private company's stock, kept by hand: grants and vesting. */}
          <AccountListLink
            to="/accounts/equity"
            label={t('Equity')}
            figure={null}
          />
          {wealth.kind === 'failed' && (
            <View style={{ padding: spacing.sm }}>
              <WealthAlert onRetry={wealth.retry}>
                <Trans>Your accounts could not be loaded.</Trans>
              </WealthAlert>
            </View>
          )}
          {wealth.kind === 'ready' && wealth.sources.failures.length > 0 && (
            <View style={{ padding: spacing.sm }}>
              <WealthFailures sources={wealth.sources} retry={wealth.retry} />
            </View>
          )}
          {types.map(entry => {
            const label = classLabel(t, entry.class);
            return (
              <View
                key={entry.class}
                {...reorderItem(entry.class)}
                style={{
                  opacity: reorder.draggedId === entry.class ? 0.5 : undefined,
                  marginTop: spacing.sm,
                  paddingTop: spacing.sm,
                  borderTop: `1px solid ${theme.sidebarBorder}`,
                }}
              >
                <View className={headingClass}>
                  <AccountListLink
                    to={`/accounts/${entry.class}`}
                    label={label}
                    figure={<TotalFigure total={entry.total} />}
                    isHeading
                  />
                  <Grip
                    grip={reorder.gripFor(entry.class)}
                    name={label}
                    style={{ position: 'absolute', left: 0, top: 0, bottom: 0 }}
                  />
                </View>
                <AccountTree
                  label={label}
                  side={entry.class}
                  buckets={entry.buckets}
                  showSyncDot={false}
                  isDragDisabled={false}
                  isBucketOpen={bucket => isOpen(groupKey(bucket, entry.class))}
                  onToggleBucket={bucket =>
                    toggle(groupKey(bucket, entry.class))
                  }
                  renderFigure={renderFigure}
                  renderDetail={renderDetail}
                />
              </View>
            );
          })}
          {wealth.kind === 'ready' && closed.length > 0 && (
            <View
              style={{
                marginTop: spacing.sm,
                paddingTop: spacing.sm,
                borderTop: `1px solid ${theme.sidebarBorder}`,
              }}
            >
              <ClosedSection
                accounts={closed}
                isOpen={isOpen('closed')}
                onToggle={() => toggle('closed')}
                isDragDisabled={false}
              />
            </View>
          )}
        </View>
      </View>
      <DropLine place={reorder.line} />
    </View>
  );
}
