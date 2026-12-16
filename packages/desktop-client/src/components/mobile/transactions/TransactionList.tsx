import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  Collection,
  Header,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  ListLayout,
  Virtualizer,
} from 'react-aria-components';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { SvgDelete } from '@actual-app/components/icons/v0';
import { SvgDotsHorizontalTriple } from '@actual-app/components/icons/v1';
import { Menu } from '@actual-app/components/menu';
import type { MenuItem, MenuItemObject } from '@actual-app/components/menu';
import { Popover } from '@actual-app/components/popover';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { DayFigures } from '@actual-app/core/server/transactions/figures';
import { validForMerge } from '@actual-app/core/shared/merge';
import { isPreviewId } from '@actual-app/core/shared/transactions';
import { validForTransfer } from '@actual-app/core/shared/transfer';
import { groupById, integerToCurrency } from '@actual-app/core/shared/util';
import type { IntegerAmount } from '@actual-app/core/shared/util';
import type {
  CategoryEntity,
  TransactionEntity,
} from '@actual-app/core/types/models';

import { FloatingActionBar } from '#components/mobile/FloatingActionBar';
import { DayHeading } from '#components/transactions/table/DayHeading';
import { ExpectedHeading } from '#components/transactions/table/ExpectedHeading';
import { expectedSummary } from '#components/transactions/table/expectedSummary';
import { useAccounts } from '#hooks/useAccounts';
import { useCategoriesById } from '#hooks/useCategories';
import { useLocale } from '#hooks/useLocale';
import { useLocalPref } from '#hooks/useLocalPref';
import { useNavigate } from '#hooks/useNavigate';
import { usePayees } from '#hooks/usePayees';
import { useScrollListener } from '#hooks/useScrollListener';
import { useSelectedDispatch, useSelectedItems } from '#hooks/useSelected';
import { useTransactionBatchActions } from '#hooks/useTransactionBatchActions';
import { useUndo } from '#hooks/useUndo';
import { setNotificationInset } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

import { ROW_HEIGHT, TransactionListItem } from './TransactionListItem';

const NOTIFICATION_BOTTOM_INSET = 75;
// Both kinds of heading, so that any row's place is known without drawing it.
const HEADING_HEIGHT = 44;
const EXPECTED = 'expected';

type LoadingProps = {
  style?: CSSProperties;
  'aria-label': string;
};

function Loading({ style, 'aria-label': ariaLabel }: LoadingProps) {
  const { t } = useTranslation();
  return (
    <View
      aria-label={ariaLabel || t('Loading...')}
      style={{
        backgroundColor: theme.mobilePageBackground,
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        ...style,
      }}
    >
      <AnimatedLoading width={25} height={25} />
    </View>
  );
}

type TransactionListProps = {
  isLoading: boolean;
  transactions: readonly TransactionEntity[];
  /** Scheduled payments, folded into one line above the days. */
  expected?: readonly TransactionEntity[];
  /** What the days add up to, for their headings. */
  dayFigures?: readonly DayFigures[];
  /** Says whose each transaction is. */
  showAccount?: boolean;
  showRunningBalances?: boolean;
  runningBalances?: Map<TransactionEntity['id'], IntegerAmount>;
  onOpenTransaction?: (transaction: TransactionEntity) => void;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  showMakeTransfer?: boolean;
  isReconciling?: boolean;
  onToggleTransactionCleared?: (transaction: TransactionEntity) => void;
  /** Instead of rows, when there are none. */
  empty?: ReactNode;
  /** The height of what lies over the bottom of the page. */
  bottomInset?: number;
};

export function TransactionList({
  isLoading,
  transactions,
  expected = [],
  dayFigures = [],
  showAccount = false,
  showRunningBalances,
  runningBalances,
  onOpenTransaction,
  isLoadingMore,
  onLoadMore,
  showMakeTransfer = false,
  isReconciling = false,
  onToggleTransactionCleared,
  empty,
  bottomInset = 0,
}: TransactionListProps) {
  const locale = useLocale();
  const { t } = useTranslation();
  const { data: payees = [] } = usePayees();
  // The desktop's account pages fold them the same way.
  const [showsExpected = false, setShowsExpected] = useLocalPref(
    'accounts.showExpected',
  );
  const figuresByDay = new Map(dayFigures.map(day => [day.date, day]));

  // By day. The transactions come in order.
  const sections: {
    id: string;
    date: TransactionEntity['date'];
    transactions: TransactionEntity[];
  }[] = [];
  for (const transaction of transactions) {
    const isPreview = isPreviewId(transaction.id);
    const last = sections[sections.length - 1];
    const id = `${isPreview ? 'preview/' : ''}${transaction.date}`;
    if (isPreview && transaction.is_child) continue;
    if (last?.id === id) {
      last.transactions.push(transaction);
    } else if (!sections.some(section => section.id === id)) {
      sections.push({
        id,
        date: transaction.date,
        transactions: [transaction],
      });
    } else {
      // Only for a moment, while a changed date is being saved.
      sections.push({
        id: `${id}/${transaction.id}`,
        date: transaction.date,
        transactions: [transaction],
      });
    }
  }
  if (expected.length > 0 && sections.length > 0) {
    sections.unshift({
      id: EXPECTED,
      date: expected[0].date,
      transactions: showsExpected ? [...expected] : [],
    });
  }

  const isTransfer = (id: string) => {
    const payment = expected.find(payment => payment.id === id);
    return payees.some(
      payee => payee.id === payment?.payee && payee.transfer_acct,
    );
  };
  const expectedHeading = expected.length > 0 && (
    <View style={{ padding: `0 ${spacing.lg}px` }}>
      <ExpectedHeading
        summary={expectedSummary(expected, isTransfer)}
        height={HEADING_HEIGHT}
        isOpen={showsExpected}
        onToggle={() => setShowsExpected(!showsExpected)}
      />
    </View>
  );

  const dispatchSelected = useSelectedDispatch();
  const selectedTransactions = useSelectedItems();

  const onTransactionPress: (
    transaction: TransactionEntity,
    isLongPress?: boolean,
  ) => void = useCallback(
    (transaction, isLongPress = false) => {
      const isPreview = isPreviewId(transaction.id);
      if (!isPreview && (isLongPress || selectedTransactions.size > 0)) {
        dispatchSelected({ type: 'select', id: transaction.id });
      } else {
        onOpenTransaction?.(transaction);
      }
    },
    [dispatchSelected, onOpenTransaction, selectedTransactions],
  );

  useScrollListener(
    useCallback(
      ({ hasScrolledToEnd }) => {
        if (hasScrolledToEnd('down', 100)) {
          onLoadMore?.();
        }
      },
      [onLoadMore],
    ),
  );

  return (
    <View style={{ flex: 1 }}>
      {isLoading && (
        <Loading
          style={{ flex: 'none', paddingBottom: 8 }}
          aria-label={t('Loading transactions...')}
        />
      )}
      <View style={{ flex: 1 }}>
        <Virtualizer
          layout={ListLayout}
          layoutOptions={{
            rowHeight: ROW_HEIGHT,
            headingHeight: HEADING_HEIGHT,
            padding: 0,
          }}
        >
          <ListBox
            aria-label={t('Transaction list')}
            selectionMode={
              selectedTransactions.size > 0 ? 'multiple' : 'single'
            }
            style={{ flex: 1, overflow: 'auto' }}
            selectedKeys={selectedTransactions}
            dependencies={[
              selectedTransactions,
              locale,
              onTransactionPress,
              runningBalances,
              showRunningBalances,
              isReconciling,
              onToggleTransactionCleared,
              showAccount,
              dayFigures,
              expected,
              showsExpected,
              t,
            ]}
            renderEmptyState={() =>
              !isLoading && (
                <>
                  {expectedHeading}
                  {empty === undefined ? (
                    <Text
                      size="large"
                      style={{ padding: spacing.lg, textAlign: 'center' }}
                    >
                      <Trans>No transactions</Trans>
                    </Text>
                  ) : (
                    empty
                  )}
                </>
              )
            }
            items={sections}
          >
            {section => (
              <ListBoxSection>
                <Header
                  style={{
                    position: 'sticky',
                    top: '0',
                    width: '100%',
                    zIndex: 10,
                    backgroundColor: theme.mobilePageBackground,
                  }}
                >
                  {section.id === EXPECTED ? (
                    expectedHeading
                  ) : (
                    <DayHeading
                      date={section.date}
                      height={HEADING_HEIGHT}
                      figures={
                        section.id.startsWith('preview/')
                          ? undefined
                          : figuresByDay.get(section.date)
                      }
                      insetLeft={spacing.lg}
                      insetRight={spacing.lg}
                    />
                  )}
                </Header>
                <Collection items={section.transactions}>
                  {transaction => (
                    <ListBoxItem textValue={transaction.id} value={transaction}>
                      {itemProps => (
                        <TransactionListItem
                          data-testid="transaction-row"
                          {...itemProps}
                          showRunningBalance={showRunningBalances}
                          runningBalance={runningBalances?.get(transaction.id)}
                          transaction={transaction}
                          showAccount={showAccount}
                          showDate={section.id === EXPECTED}
                          isReconciling={isReconciling}
                          onPress={trans => onTransactionPress(trans)}
                          onLongPress={trans => onTransactionPress(trans, true)}
                          onToggleCleared={onToggleTransactionCleared}
                        />
                      )}
                    </ListBoxItem>
                  )}
                </Collection>
              </ListBoxSection>
            )}
          </ListBox>
        </Virtualizer>
      </View>

      {isLoadingMore && (
        <Loading
          aria-label={t('Loading more transactions...')}
          style={{
            // Same height as transaction list item
            height: ROW_HEIGHT,
          }}
        />
      )}

      {selectedTransactions.size > 0 && (
        <SelectedTransactionsFloatingActionBar
          transactions={transactions}
          showMakeTransfer={showMakeTransfer}
          bottomInset={bottomInset}
        />
      )}
    </View>
  );
}

type SelectedTransactionsFloatingActionBarProps = {
  transactions: readonly TransactionEntity[];
  showMakeTransfer: boolean;
  bottomInset: number;
};

function SelectedTransactionsFloatingActionBar({
  transactions,
  showMakeTransfer,
  bottomInset,
}: SelectedTransactionsFloatingActionBarProps) {
  const { t } = useTranslation();
  const editMenuTriggerRef = useRef(null);
  const [isEditMenuOpen, setIsEditMenuOpen] = useState(false);
  const moreOptionsMenuTriggerRef = useRef(null);
  const [isMoreOptionsMenuOpen, setIsMoreOptionsMenuOpen] = useState(false);
  const getMenuItemStyle = useCallback(
    <T extends string>(item: MenuItemObject<T>) => ({
      ...styles.mobileMenuItem,
      color: theme.mobileHeaderText,
      ...(item.disabled === true && { color: theme.buttonBareDisabledText }),
      ...(item.name === 'delete' && { color: theme.errorTextMenu }),
    }),
    [],
  );
  const selectedTransactions = useSelectedItems();
  const selectedTransactionsArray = Array.from(selectedTransactions);
  const dispatchSelected = useSelectedDispatch();

  const buttonProps = useMemo(
    () => ({
      style: {
        ...styles.mobileMenuItem,
        color: 'currentColor',
        height: styles.mobileMinHeight,
      },
      activeStyle: {
        color: 'currentColor',
      },
      hoveredStyle: {
        color: 'currentColor',
      },
    }),
    [],
  );

  const allTransactionsAreLinked = useMemo(() => {
    return transactions
      .filter(t => selectedTransactions.has(t.id))
      .every(t => t.schedule);
  }, [transactions, selectedTransactions]);

  const isMoreThanOne = selectedTransactions.size > 1;

  const { showUndoNotification } = useUndo();
  const {
    onBatchEdit,
    onBatchDuplicate,
    onBatchDelete,
    onBatchLinkSchedule,
    onBatchUnlinkSchedule,
    onSetTransfer,
    onMerge,
  } = useTransactionBatchActions();

  const navigate = useNavigate();
  const { data: accounts = [] } = useAccounts();
  const accountsById = useMemo(() => groupById(accounts), [accounts]);

  const { data: payees = [] } = usePayees();
  const payeesById = useMemo(() => groupById(payees), [payees]);

  const {
    data: { list: categoriesById } = {
      list: {} as Record<string, CategoryEntity>,
    },
  } = useCategoriesById();

  const dispatch = useDispatch();
  useEffect(() => {
    dispatch(
      setNotificationInset({
        inset: { bottom: NOTIFICATION_BOTTOM_INSET + bottomInset },
      }),
    );
    return () => {
      dispatch(setNotificationInset(null));
    };
  }, [bottomInset, dispatch]);

  const twoTransactions: [TransactionEntity, TransactionEntity] | undefined =
    useMemo(() => {
      // only two selected
      if (selectedTransactionsArray.length !== 2) {
        return undefined;
      }

      const [a, b] = selectedTransactionsArray.map(id =>
        transactions.find(t => t.id === id),
      );
      if (!a || !b) {
        return undefined;
      }

      return [a, b];
    }, [selectedTransactionsArray, transactions]);

  const canBeTransfer = useMemo(() => {
    if (!twoTransactions) {
      return false;
    }
    const [fromTrans, toTrans] = twoTransactions;
    return validForTransfer(fromTrans, toTrans);
  }, [twoTransactions]);

  const canMerge = useMemo(() => {
    return Boolean(
      twoTransactions && validForMerge(twoTransactions[0], twoTransactions[1]),
    );
  }, [twoTransactions]);

  const moreOptionsMenuItems: MenuItem<string>[] = [
    {
      name: 'duplicate',
      text: t('Duplicate'),
    },
    {
      name: allTransactionsAreLinked ? 'unlink-schedule' : 'link-schedule',
      text: allTransactionsAreLinked
        ? t('Unlink schedule')
        : t('Link schedule'),
    },
    {
      name: 'delete',
      text: t('Delete'),
    },
    {
      name: 'merge',
      text: t('Merge'),
      disabled: !canMerge,
    },
  ];

  if (showMakeTransfer) {
    moreOptionsMenuItems.splice(2, 0, {
      name: 'transfer',
      text: t('Make transfer'),
      disabled: !canBeTransfer,
    });
  }

  return (
    <FloatingActionBar
      style={{
        bottom: `calc(${bottomInset + 10}px + env(safe-area-inset-bottom))`,
      }}
    >
      <View
        style={{
          flex: 1,
          padding: 8,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'flex-start',
          }}
        >
          <Button
            variant="bare"
            {...buttonProps}
            style={{ ...buttonProps.style, marginRight: 4 }}
            onPress={() => {
              if (selectedTransactions.size > 0) {
                dispatchSelected({ type: 'select-none' });
              }
            }}
          >
            <SvgDelete width={10} height={10} />
          </Button>
          <Text style={styles.mediumText}>
            {selectedTransactions.size}{' '}
            {isMoreThanOne ? 'transactions' : 'transaction'} selected
          </Text>
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 4,
          }}
        >
          <Button
            variant="bare"
            ref={editMenuTriggerRef}
            aria-label={t('Edit fields')}
            onPress={() => {
              setIsEditMenuOpen(true);
            }}
            {...buttonProps}
          >
            <Trans>Edit</Trans>
          </Button>

          <Popover
            triggerRef={editMenuTriggerRef}
            isOpen={isEditMenuOpen}
            onOpenChange={() => setIsEditMenuOpen(false)}
            style={{ width: 200 }}
          >
            <Menu
              getItemStyle={getMenuItemStyle}
              style={{ backgroundColor: theme.floatingActionBarBackground }}
              onMenuSelect={name => {
                void onBatchEdit?.({
                  name,
                  ids: selectedTransactionsArray,
                  onSuccess: (ids, name, value, mode) => {
                    let displayValue;
                    switch (name) {
                      case 'account':
                        displayValue =
                          accountsById[String(value)]?.name ?? value;
                        break;
                      case 'category':
                        displayValue =
                          categoriesById[String(value)]?.name ?? value;
                        break;
                      case 'payee':
                        displayValue = payeesById[String(value)]?.name ?? value;
                        break;
                      case 'amount':
                        displayValue = Number.isNaN(Number(value))
                          ? value
                          : integerToCurrency(Number(value));
                        break;
                      case 'notes':
                        displayValue = `${mode} with ${String(value)}`;
                        break;
                      default:
                        displayValue = value;
                        break;
                    }

                    showUndoNotification({
                      message: `Successfully updated ${name} of ${ids.length} transaction${ids.length > 1 ? 's' : ''} to [${String(displayValue)}](#${String(displayValue)}).`,
                      messageActions: {
                        [String(displayValue)]: () => {
                          switch (name) {
                            case 'account':
                              void navigate(`/accounts/${String(value)}`);
                              break;
                            case 'category':
                              void navigate(`/categories/${String(value)}`);
                              break;
                            case 'payee':
                              void navigate('/settings/payees');
                              break;
                            default:
                              break;
                          }
                        },
                      },
                    });
                  },
                });
                setIsEditMenuOpen(false);
              }}
              items={[
                // Add support later on.
                // {
                //   name: 'date',
                //   text: 'Date',
                // },
                {
                  name: 'account',
                  text: t('Account'),
                },
                {
                  name: 'payee',
                  text: t('Payee'),
                },
                {
                  name: 'notes',
                  text: t('Notes'),
                },
                {
                  name: 'category',
                  text: t('Category'),
                },
                // Add support later on until we have more user friendly amount input modal.
                // {
                //   name: 'amount',
                //   text: 'Amount',
                // },
                {
                  name: 'cleared',
                  text: t('Cleared'),
                },
              ]}
            />
          </Popover>

          <Button
            variant="bare"
            ref={moreOptionsMenuTriggerRef}
            aria-label={t('More options')}
            onPress={() => {
              setIsMoreOptionsMenuOpen(true);
            }}
            {...buttonProps}
          >
            <SvgDotsHorizontalTriple
              width={16}
              height={16}
              style={{ color: 'currentColor' }}
            />
          </Button>

          <Popover
            triggerRef={moreOptionsMenuTriggerRef}
            isOpen={isMoreOptionsMenuOpen}
            onOpenChange={() => setIsMoreOptionsMenuOpen(false)}
            style={{ width: 200 }}
          >
            <Menu
              getItemStyle={getMenuItemStyle}
              style={{ backgroundColor: theme.floatingActionBarBackground }}
              onMenuSelect={type => {
                if (type === 'duplicate') {
                  void onBatchDuplicate?.({
                    ids: selectedTransactionsArray,
                    onSuccess: ids => {
                      showUndoNotification({
                        message: t(
                          'Successfully duplicated {{count}} transactions.',
                          { count: ids.length },
                        ),
                      });
                    },
                  });
                } else if (type === 'link-schedule') {
                  void onBatchLinkSchedule?.({
                    ids: selectedTransactionsArray,
                    onSuccess: (ids, schedule) => {
                      // TODO: When schedule becomes available in mobile, update undo notification message
                      // with `messageActions` to open the schedule when the schedule name is clicked.
                      showUndoNotification({
                        message: t(
                          'Successfully linked {{count}} transactions to {{schedule}}.',
                          { count: ids.length, schedule: schedule.name },
                        ),
                      });
                    },
                  });
                } else if (type === 'unlink-schedule') {
                  void onBatchUnlinkSchedule?.({
                    ids: selectedTransactionsArray,
                    onSuccess: ids => {
                      showUndoNotification({
                        message: t(
                          'Successfully unlinked {{count}} transactions from their respective schedules.',
                          { count: ids.length },
                        ),
                      });
                    },
                  });
                } else if (type === 'delete') {
                  void onBatchDelete?.({
                    ids: selectedTransactionsArray,
                    onSuccess: ids => {
                      showUndoNotification({
                        type: 'warning',
                        message: t(
                          'Successfully deleted {{count}} transactions.',
                          { count: ids.length },
                        ),
                      });
                    },
                  });
                } else if (type === 'transfer') {
                  void onSetTransfer?.(selectedTransactionsArray, payees, ids =>
                    showUndoNotification({
                      message: t(
                        'Successfully marked {{count}} transactions as transfer.',
                        {
                          count: ids.length,
                        },
                      ),
                    }),
                  );
                } else if (type === 'merge') {
                  void onMerge?.(selectedTransactionsArray, () =>
                    showUndoNotification({
                      message: t('Successfully merged transactions'),
                    }),
                  );
                }
                setIsMoreOptionsMenuOpen(false);
              }}
              items={moreOptionsMenuItems}
            />
          </Popover>
        </View>
      </View>
    </FloatingActionBar>
  );
}
