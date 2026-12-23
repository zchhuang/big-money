import { useEffect } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useLocation, useSearchParams } from 'react-router';

import { Button } from '@actual-app/components/button';
import { SvgAdd } from '@actual-app/components/icons/v1';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { isPreviewId } from '@actual-app/core/shared/transactions';
import type { TransactionEntity } from '@actual-app/core/types/models';

import {
  useSyncAndDownloadMutation,
  useUpdateAccountMutation,
} from '#accounts';
import { markAccountRead } from '#accounts/accountsSlice';
import * as reconciliation from '#accounts/reconciliation';
import { accountTitle } from '#components/accounts/accountTitle';
import { BankBalanceCheck } from '#components/accounts/BankBalanceCheck';
import { FiguresLine } from '#components/accounts/FiguresLine';
import { FilterBar } from '#components/accounts/filters/FilterBar';
import { ListedFilters } from '#components/accounts/filters/ListedFilters';
import { NoMatches } from '#components/accounts/filters/NoMatches';
import {
  asksForValuations,
  listedRows,
  valuationsCondition,
} from '#components/accounts/filters/valuations';
import { importFile } from '#components/accounts/importFile';
import { ValueChanges } from '#components/accounts/ValueChanges';
import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { PullToRefresh } from '#components/mobile/PullToRefresh';
import { TransactionList } from '#components/mobile/transactions/TransactionList';
import { MobilePageHeader, Page } from '#components/Page';
import { SuggestedCategoriesContext } from '#components/transactions/table/SuggestedCategories';
import { useAccount } from '#hooks/useAccount';
import { useAccountPreviewTransactions } from '#hooks/useAccountPreviewTransactions';
import { DisplayPayeeProvider } from '#hooks/useDisplayPayee';
import { useNavigate } from '#hooks/useNavigate';
import { SelectedProvider, useSelected } from '#hooks/useSelected';
import { useSheetValue } from '#hooks/useSheetValue';
import { useSuggestedCategories } from '#hooks/useSuggestedCategories';
import { useSyncedPref } from '#hooks/useSyncedPref';
import { useTransactionBatchActions } from '#hooks/useTransactionBatchActions';
import { useTransactionFigures } from '#hooks/useTransactionFigures';
import { useTransactionFilters } from '#hooks/useTransactionFilters';
import {
  calculateRunningBalancesTopDown,
  useTransactions,
} from '#hooks/useTransactions';
import { pushModal } from '#modals/modalsSlice';
import { useMoneyOwed } from '#money-owed/useMoneyOwed';
import { useDispatch } from '#redux';
import * as bindings from '#spreadsheet/bindings';

import { AccountHeading } from './AccountHeading';
import { AccountsTabs } from './AccountsTabs';
import { ALL_ACCOUNTS_ID } from './allAccountsId';
import { EmptyAccount } from './EmptyAccount';
import { phoneRows } from './phoneRows';
import { ReconcilingBanner } from './ReconcilingBanner';
import { useAccountFilters } from './useAccountFilters';
import { useAccountQuery } from './useAccountQuery';
import { useOpenAccountMenu } from './useOpenAccountMenu';
import { useOpenPreviewMenu } from './useOpenPreviewMenu';

const NO_IDS: string[] = [];

type AccountTransactionsProps = {
  /** The account, type or side in the page's address; none for all. */
  view: string | undefined;
  typeAccountIds: string[] | undefined;
};

export function AccountTransactions({
  view,
  typeAccountIds,
}: AccountTransactionsProps) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const account = useAccount(view ?? '');
  const accountId = account?.id;
  const title =
    accountTitle(t, view, account, location.state?.filterName) ?? '';
  const openMenu = useOpenAccountMenu(account, view, title);
  const openPreviewMenu = useOpenPreviewMenu();

  const [searchParams, setSearchParams] = useSearchParams();
  const reconcileTo = parseInt(searchParams.get('reconcile') ?? '', 10);
  const isReconciling = accountId !== undefined && !Number.isNaN(reconcileTo);

  const [hideReconciled] = useSyncedPref(
    `hide-reconciled-${view ?? ALL_ACCOUNTS_ID}`,
  );
  const [showBalances] = useSyncedPref(`show-balances-${accountId}`);

  const suggested = useSuggestedCategories();
  const savedFilters = useTransactionFilters();
  const {
    filters,
    filterId,
    isFiltered,
    onSearch,
    onCheck,
    onApplyFilter,
    onUpdateFilter,
    onDeleteFilter,
    onConditionsOpChange,
    onReloadSavedFilter,
    onClearFilters,
    onClearAll,
    keepForBack,
  } = useAccountFilters(savedFilters);
  const moneyOwed = useMoneyOwed();
  const { query, balancesQuery, uncheckedQuery, isNarrowed, getQueryWithout } =
    useAccountQuery({
      accountId: typeAccountIds ?? view,
      filters,
      hidesReconciled: hideReconciled === 'true' && !isReconciling,
      suggestedIds: suggested.ids ?? NO_IDS,
      owedIds: moneyOwed.outstanding,
    });

  const balance = useSheetValue<'account', 'balance' | 'accounts-balance'>(
    accountId
      ? bindings.accountBalance(accountId)
      : bindings.allAccountBalance(),
  );
  const hasRunningBalances =
    showBalances === 'true' && accountId !== undefined && !isNarrowed;
  const {
    transactions: loaded,
    runningBalances,
    isPending,
    isPlaceholderData,
    isFetchingNextPage,
    fetchNextPage,
  } = useTransactions({
    // With filters, a split comes with all its parts, and which of them match.
    query: (hasRunningBalances ? balancesQuery : query)
      ?.options({ splits: isNarrowed ? 'grouped' : 'all' })
      .select('*'),
    options: {
      calculateRunningBalances: hasRunningBalances
        ? calculateRunningBalancesTopDown
        : false,
      startingBalance: balance || 0,
    },
  });
  const rows = phoneRows(listedRows([...loaded], filters.filterConditions));
  // The rows first: the database answers one question at a time.
  const isLoading = isPending || isPlaceholderData;
  const figures = useTransactionFigures(isLoading ? null : query);

  const previews = useAccountPreviewTransactions({ accountId });
  const expected =
    isNarrowed || isReconciling
      ? []
      : previews.previewTransactions.filter(preview => !preview.is_child);
  const listed = [...expected, ...rows];
  const selected = useSelected('transactions', listed, []);

  useEffect(() => {
    if (accountId) dispatch(markAccountRead({ id: accountId }));
  }, [accountId, dispatch]);

  const { mutate: syncAndDownload } = useSyncAndDownloadMutation();
  const { mutate: updateAccount } = useUpdateAccountMutation();
  const { onBatchEdit } = useTransactionBatchActions();

  function onOpenTransaction({ id }: TransactionEntity) {
    if (isPreviewId(id)) {
      openPreviewMenu(id);
      return;
    }
    keepForBack();
    void navigate(`/transactions/${id}`);
  }
  function onAddTransaction() {
    keepForBack();
    void navigate('/transactions/new', { state: { accountId } });
  }

  async function onDoneReconciling() {
    if (!account) return;
    await reconciliation.finishReconciliation(account.id, reconcileTo);
    updateAccount({
      account: { ...account, last_reconciled: String(Date.now()) },
    });
    setSearchParams(
      prev => {
        prev.delete('reconcile');
        return prev;
      },
      { replace: true },
    );
  }
  async function onCreateReconciliationTransaction(difference: number) {
    if (!accountId) return;
    await reconciliation.createReconciliationTransaction(accountId, difference);
  }
  function onToggleCleared({ id, reconciled }: TransactionEntity) {
    if (isPreviewId(id)) return;
    if (!reconciled) {
      void onBatchEdit({ name: 'cleared', ids: [id] });
      return;
    }
    dispatch(
      pushModal({
        modal: {
          name: 'confirm-transaction-edit',
          options: {
            confirmReason: 'unlockReconciled',
            onConfirm: () => void reconciliation.unlockTransaction(id),
          },
        },
      }),
    );
  }

  const listedAccountIds = account ? [account.id] : typeAccountIds;

  let empty = (
    <View style={{ padding: spacing.xl, alignItems: 'center' }}>
      <Trans>No transactions</Trans>
    </View>
  );
  if (isFiltered) {
    empty = <NoMatches onClearAll={onClearAll} />;
  } else if (account && hideReconciled !== 'true') {
    empty = (
      <EmptyAccount
        isLinked={!!account.account_id}
        onAdd={onAddTransaction}
        onImport={
          account.closed
            ? undefined
            : () => void importFile(account.id, dispatch)
        }
      />
    );
  }

  return (
    <Page
      header={
        <MobilePageHeader
          title={t('Accounts')}
          privacyToggle
          leftContent={
            (view !== undefined || location.state?.goBack) && (
              <MobileBackButton />
            )
          }
          rightContent={
            <Button
              variant="bare"
              aria-label={t('Add transaction')}
              style={{ margin: 10 }}
              onPress={onAddTransaction}
            >
              <SvgAdd width={20} height={20} />
            </Button>
          }
        />
      }
      padding={0}
    >
      <AccountsTabs />
      {account && isReconciling && (
        <ReconcilingBanner
          account={account}
          targetBalance={reconcileTo}
          onDone={onDoneReconciling}
          onCreateTransaction={onCreateReconciliationTransaction}
        />
      )}
      <AccountHeading
        name={title}
        view={view}
        account={account}
        isReconciling={isReconciling}
        onOpenMenu={openMenu}
      />
      {account && !isReconciling && (
        <BankBalanceCheck
          accountId={account.id}
          onAdjust={onCreateReconciliationTransaction}
          style={{ margin: `${spacing.sm}px ${spacing.lg}px` }}
        />
      )}
      {listedAccountIds && !isReconciling && (
        <ValueChanges
          accountIds={listedAccountIds}
          onShowMonths={
            asksForValuations(filters.filterConditions)
              ? undefined
              : () => onApplyFilter(valuationsCondition(t))
          }
          style={{
            flexShrink: 0,
            margin: `${spacing.sm}px ${spacing.lg}px`,
          }}
        />
      )}
      <View style={{ flexShrink: 0 }}>
        <FilterBar
          view={view}
          accountName={title}
          filters={filters}
          uncheckedQuery={isLoading ? null : uncheckedQuery}
          suggestedIds={suggested.ids ?? NO_IDS}
          getQueryWithout={getQueryWithout}
          onSearch={onSearch}
          onCheck={onCheck}
          onApplyFilter={onApplyFilter}
          onUpdateFilter={onUpdateFilter}
          onDeleteFilter={onDeleteFilter}
        />
        <View
          style={{
            padding: `${spacing.xxs}px ${spacing.lg}px ${spacing.sm}px`,
          }}
        >
          {(isFiltered || !isReconciling) && <FiguresLine figures={figures} />}
          {isFiltered && (
            <ListedFilters
              conditions={filters.filterConditions}
              conditionsOp={filters.filterConditionsOp}
              onUpdateFilter={onUpdateFilter}
              onDeleteFilter={onDeleteFilter}
              onClearFilters={onClearFilters}
              onReloadSavedFilter={onReloadSavedFilter}
              filterId={filterId}
              savedFilters={savedFilters}
              onConditionsOpChange={onConditionsOpChange}
              onClearAll={onClearAll}
            />
          )}
        </View>
      </View>
      <SuggestedCategoriesContext value={suggested.names}>
        <DisplayPayeeProvider transactions={listed}>
          <SelectedProvider instance={selected}>
            <PullToRefresh
              isPullable={!isLoading}
              onRefresh={async () => syncAndDownload({ id: accountId })}
              style={{ '& .ptr__children': { display: 'flex' } }}
            >
              <TransactionList
                isLoading={isPending}
                transactions={rows}
                expected={expected}
                dayFigures={figures ?? []}
                showAccount={!account}
                showRunningBalances={hasRunningBalances}
                runningBalances={
                  new Map([...previews.runningBalances, ...runningBalances])
                }
                isLoadingMore={isFetchingNextPage}
                onLoadMore={fetchNextPage}
                onOpenTransaction={onOpenTransaction}
                showMakeTransfer={!account}
                isReconciling={isReconciling}
                onToggleTransactionCleared={onToggleCleared}
                empty={isLoading ? null : empty}
                bottomInset={MOBILE_NAV_HEIGHT}
              />
            </PullToRefresh>
          </SelectedProvider>
        </DisplayPayeeProvider>
      </SuggestedCategoriesContext>
      {/* The tab bar lies over the page. */}
      <View
        style={{
          flexShrink: 0,
          height: `calc(${MOBILE_NAV_HEIGHT}px + env(safe-area-inset-bottom))`,
        }}
      />
    </Page>
  );
}
