import { useEffect, useMemo } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { Trans, useTranslation } from 'react-i18next';

import { Button, ButtonWithLoading } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { radius, spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { validForMerge } from '@actual-app/core/shared/merge';
import { q } from '@actual-app/core/shared/query';
import {
  extractScheduleConds,
  scheduleIsRecurring,
} from '@actual-app/core/shared/schedules';
import { isPreviewId } from '@actual-app/core/shared/transactions';
import { validForTransfer } from '@actual-app/core/shared/transfer';
import type { TransactionEntity } from '@actual-app/core/types/models';

import { useSchedules } from '#hooks/useSchedules';
import { useSelectedDispatch, useSelectedItems } from '#hooks/useSelected';
import { pushModal } from '#modals/modalsSlice';
import { setNotificationInset } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

import { SelectionBarMenu } from './SelectionBarMenu';

/** Keeps messages, such as the one with Undo, above the bar. */
const MESSAGE_INSET = 64;

type SelectionBarProps = {
  onSelectAll: () => void;
  getTransaction: (id: string) => TransactionEntity | undefined;
  onShow: (selectedIds: string[]) => void;
  onDuplicate: (selectedIds: string[]) => void;
  onDelete: (selectedIds: string[]) => void;
  onEdit: (
    type:
      | 'date'
      | 'amount'
      | 'account'
      | 'payee'
      | 'notes'
      | 'category'
      | 'cleared',
    selectedIds: string[],
  ) => void;
  /** Not for an account outside the budget, which has no categories. */
  showCategorize: boolean;
  onCategorize: (selectedIds: string[]) => void;
  isCategorizing: boolean;
  onLinkSchedule: (selectedIds: string[]) => void;
  onUnlinkSchedule: (selectedIds: string[]) => void;
  onCreateRule: (selectedIds: string[]) => void;
  onRunRules: (selectedIds: string[]) => void;
  onSetTransfer: (selectedIds: string[]) => void;
  onScheduleAction: (
    action: 'post-transaction' | 'post-transaction-today' | 'skip' | 'complete',
    selectedIds: TransactionEntity['id'][],
  ) => void;
  showMakeTransfer: boolean;
  onMakeAsSplitTransaction: (selectedIds: string[]) => void;
  onMakeAsNonSplitTransactions: (selectedIds: string[]) => void;
  onMergeTransactions: (selectedIds: string[]) => void;
};

/**
 * What can be done with the selected rows, floating over the end of the table.
 * Nothing while none are selected.
 */
export function SelectionBar({
  onSelectAll,
  getTransaction,
  onShow,
  onDuplicate,
  onDelete,
  onEdit,
  showCategorize,
  onCategorize,
  isCategorizing,
  onLinkSchedule,
  onUnlinkSchedule,
  onCreateRule,
  onRunRules,
  onSetTransfer,
  onScheduleAction,
  showMakeTransfer,
  onMakeAsSplitTransaction,
  onMakeAsNonSplitTransactions,
  onMergeTransactions,
}: SelectionBarProps) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const selectedItems = useSelectedItems();
  const dispatchSelected = useSelectedDispatch();
  const selectedIds = useMemo(() => [...selectedItems], [selectedItems]);

  const isShown = selectedIds.length > 0;
  useEffect(() => {
    if (!isShown) return;
    dispatch(setNotificationInset({ inset: { bottom: MESSAGE_INSET } }));
    return () => {
      dispatch(setNotificationInset(null));
    };
  }, [dispatch, isShown]);

  const scheduleIds = useMemo(() => {
    return selectedIds
      .filter(id => isPreviewId(id))
      .map(id => id.split('/')[1]);
  }, [selectedIds]);

  const scheduleQuery = useMemo(() => {
    return q('schedules')
      .filter({ id: { $oneof: scheduleIds } })
      .select('*');
  }, [scheduleIds]);

  const { schedules: selectedSchedules } = useSchedules({
    query: scheduleQuery,
  });

  const types = useMemo(() => {
    const items = selectedIds;
    return {
      preview: !!items.find(id => isPreviewId(id)),
      trans: !!items.find(id => !isPreviewId(id)),
    };
  }, [selectedIds]);

  const ambiguousDuplication = useMemo(() => {
    const transactions = selectedIds.map(id => getTransaction(id));

    return transactions.some(tx => tx && tx.is_child);
  }, [selectedIds, getTransaction]);

  const linked = useMemo(() => {
    return (
      !types.preview &&
      selectedIds.every(id => {
        const t = getTransaction(id);
        return t && t.schedule;
      })
    );
  }, [types.preview, selectedIds, getTransaction]);

  const twoTransactions: [TransactionEntity, TransactionEntity] | undefined =
    useMemo(() => {
      if (selectedIds?.length !== 2) {
        return undefined;
      }
      const [t0, t1] = selectedIds.map(getTransaction);
      // previously selected transactions aren't always present in current transaction list
      if (!t0 || !t1) {
        return undefined;
      }

      return [t0, t1];
    }, [selectedIds, getTransaction]);

  const canBeTransfer = useMemo(() => {
    // only two selected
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

  const canBeSkipped = useMemo(() => {
    const recurringSchedules = selectedSchedules.filter(s => {
      const { date: dateCond } = extractScheduleConds(s._conditions);
      return scheduleIsRecurring(dateCond);
    });

    return recurringSchedules.length === selectedSchedules.length;
  }, [selectedSchedules]);

  const canBeCompleted = useMemo(() => {
    const singleSchedules = selectedSchedules.filter(s => {
      const { date: dateCond } = extractScheduleConds(s._conditions);
      return !scheduleIsRecurring(dateCond);
    });

    return singleSchedules.length === selectedSchedules.length;
  }, [selectedSchedules]);

  const canCategorize = useMemo(
    () =>
      selectedIds.some(id => {
        if (isPreviewId(id)) return false;
        const transaction = getTransaction(id);
        // One that is not loaded may need a category too.
        return (
          !transaction || (!transaction.category && !transaction.transfer_id)
        );
      }),
    [selectedIds, getTransaction],
  );

  const canMakeAsSplitTransaction = useMemo(() => {
    if (selectedIds.length <= 1 || types.preview) {
      return false;
    }

    const transactions = selectedIds.map(id => getTransaction(id));
    const [firstTransaction] = transactions;

    const areAllSameDateAndAccount = transactions.every(
      tx =>
        tx &&
        tx.date === firstTransaction?.date &&
        tx.account === firstTransaction?.account,
    );
    const areNoSplitTransactions = transactions.every(
      tx => tx && !tx.is_parent && !tx.is_child,
    );
    const areNoReconciledTransactions = transactions.every(
      tx => tx && !tx.reconciled,
    );

    return (
      areAllSameDateAndAccount &&
      areNoSplitTransactions &&
      areNoReconciledTransactions
    );
  }, [selectedIds, types, getTransaction]);

  const canUnsplitTransactions = useMemo(() => {
    if (selectedIds.length === 0 || types.preview) {
      return false;
    }

    const transactions = selectedIds.map(id => getTransaction(id));

    const areNoReconciledTransactions = transactions.every(
      tx => tx && !tx.reconciled,
    );
    const areAllSplitTransactions = transactions.every(
      tx => tx && (tx.is_parent || tx.is_child),
    );
    return areNoReconciledTransactions && areAllSplitTransactions;
  }, [selectedIds, types, getTransaction]);

  function onViewSchedule() {
    const firstId = selectedIds[0];
    let scheduleId;
    if (isPreviewId(firstId)) {
      const parts = firstId.split('/');
      scheduleId = parts[1];
    } else {
      const trans = getTransaction(firstId);
      scheduleId = trans && trans.schedule;
    }

    if (scheduleId) {
      dispatch(
        pushModal({
          modal: { name: 'schedule-edit', options: { id: scheduleId } },
        }),
      );
    }
  }

  const hotKeyOptions = {
    enabled: types.trans,
    scopes: ['app'],
  };
  useHotkeys('f', () => onShow(selectedIds), hotKeyOptions, [
    onShow,
    selectedIds,
  ]);
  useHotkeys('u', () => onDuplicate(selectedIds), hotKeyOptions, [
    onDuplicate,
    selectedIds,
  ]);
  useHotkeys('d', () => onDelete(selectedIds), hotKeyOptions, [
    onDelete,
    selectedIds,
  ]);
  useHotkeys('e', () => onEdit('date', selectedIds), hotKeyOptions, [
    onEdit,
    selectedIds,
  ]);
  useHotkeys('a', () => onEdit('account', selectedIds), hotKeyOptions, [
    onEdit,
    selectedIds,
  ]);
  useHotkeys('p', () => onEdit('payee', selectedIds), hotKeyOptions, [
    onEdit,
    selectedIds,
  ]);
  useHotkeys('n', () => onEdit('notes', selectedIds), hotKeyOptions, [
    onEdit,
    selectedIds,
  ]);
  useHotkeys('c', () => onEdit('category', selectedIds), hotKeyOptions, [
    onEdit,
    selectedIds,
  ]);
  useHotkeys('l', () => onEdit('cleared', selectedIds), hotKeyOptions, [
    onEdit,
    selectedIds,
  ]);
  useHotkeys(
    's',
    () =>
      !types.trans || linked ? onViewSchedule() : onLinkSchedule(selectedIds),
    {
      scopes: ['app'],
    },
    [onLinkSchedule, onViewSchedule, linked, selectedIds],
  );
  // edit amount (only if we're not in a merge context)
  useHotkeys(
    'm',
    () => !canMerge && onEdit('amount', selectedIds),
    hotKeyOptions,
    [onEdit, selectedIds],
  );
  // merge
  useHotkeys(
    'g',
    () => canMerge && onMergeTransactions(selectedIds),
    hotKeyOptions,
    [onMergeTransactions, selectedIds],
  );
  // make transfer
  useHotkeys(
    'r',
    () => showMakeTransfer && canBeTransfer && onSetTransfer(selectedIds),
    hotKeyOptions,
    [onSetTransfer, selectedIds, showMakeTransfer, canBeTransfer],
  );

  const moreActions = {
    show: onShow,
    duplicate: onDuplicate,
    delete: onDelete,
    'view-schedule': onViewSchedule,
    'link-schedule': onLinkSchedule,
    'unlink-schedule': onUnlinkSchedule,
    'create-rule': onCreateRule,
    'run-rules': onRunRules,
    'set-transfer': onSetTransfer,
    'make-as-split-transaction': onMakeAsSplitTransaction,
    'unsplit-transactions': onMakeAsNonSplitTransactions,
    'merge-transactions': onMergeTransactions,
  };

  if (!isShown) return null;

  const count = selectedIds.length;

  return (
    <View
      role="toolbar"
      aria-label={t('Selected transactions')}
      data-testid="selection-bar"
      style={{
        position: 'absolute',
        bottom: spacing.lg,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 300,
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'center',
        gap: spacing.xs,
        width: 'max-content',
        maxWidth: `calc(100% - ${2 * spacing.lg}px)`,
        padding: `${spacing.xs}px ${spacing.sm}px`,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: radius.sm,
        backgroundColor: theme.menuBackground,
        boxShadow: styles.popoverShadow,
        color: theme.pageText,
      }}
    >
      <span
        data-testid="selection-count"
        style={{ ...styles.tnum, fontWeight: 600, padding: '0 6px' }}
      >
        {t('{{count}} selected', { count })}
      </span>
      {types.trans ? (
        <>
          <Button
            variant="bare"
            onPress={() => onEdit('category', selectedIds)}
          >
            <Trans>Category</Trans>
          </Button>
          {showCategorize && (canCategorize || isCategorizing) && (
            <ButtonWithLoading
              variant="bare"
              isLoading={isCategorizing}
              onPress={() => onCategorize(selectedIds)}
            >
              <Trans>Categorize</Trans>
            </ButtonWithLoading>
          )}
          <SelectionBarMenu
            label={t('Edit')}
            onSelect={field => onEdit(field, selectedIds)}
            items={[
              { name: 'date', text: t('Date'), key: 'E' },
              { name: 'account', text: t('Account'), key: 'A' },
              { name: 'payee', text: t('Payee'), key: 'P' },
              { name: 'notes', text: t('Notes'), key: 'N' },
              { name: 'category', text: t('Category'), key: 'C' },
              { name: 'amount', text: t('Amount'), key: 'M' },
              { name: 'cleared', text: t('Cleared'), key: 'L' },
            ]}
          />
          <SelectionBarMenu
            label={t('More')}
            onSelect={action => moreActions[action](selectedIds)}
            items={[
              { name: 'show', text: t('Show'), key: 'F' },
              {
                name: 'duplicate',
                text: t('Duplicate'),
                key: 'U',
                disabled: ambiguousDuplication,
              },
              { name: 'delete', text: t('Delete'), key: 'D' },
              ...(linked
                ? ([
                    {
                      name: 'view-schedule',
                      text: t('View schedule'),
                      key: 'S',
                      disabled: count > 1,
                    },
                    { name: 'unlink-schedule', text: t('Unlink schedule') },
                  ] as const)
                : ([
                    {
                      name: 'link-schedule',
                      text: t('Link schedule'),
                      key: 'S',
                    },
                    { name: 'create-rule', text: t('Create rule') },
                    { name: 'run-rules', text: t('Run Rules') },
                  ] as const)),
              ...(showMakeTransfer
                ? ([
                    {
                      name: 'set-transfer',
                      text: t('Make transfer'),
                      key: 'R',
                      disabled: !canBeTransfer,
                    },
                  ] as const)
                : []),
              ...(canMakeAsSplitTransaction
                ? ([
                    {
                      name: 'make-as-split-transaction',
                      text: t('Make as split transaction'),
                    },
                  ] as const)
                : []),
              ...(canUnsplitTransactions
                ? ([
                    {
                      name: 'unsplit-transactions',
                      text: t('Unsplit {{count}} transactions', { count }),
                    },
                  ] as const)
                : []),
              ...(canMerge
                ? ([
                    { name: 'merge-transactions', text: t('Merge'), key: 'G' },
                  ] as const)
                : []),
            ]}
          />
        </>
      ) : (
        <>
          <Button
            variant="bare"
            onPress={() => onScheduleAction('post-transaction', selectedIds)}
          >
            <Trans>Post transaction</Trans>
          </Button>
          <Button
            variant="bare"
            onPress={() =>
              onScheduleAction('post-transaction-today', selectedIds)
            }
          >
            <Trans>Post transaction today</Trans>
          </Button>
          {canBeSkipped && (
            <Button
              variant="bare"
              onPress={() => onScheduleAction('skip', selectedIds)}
            >
              <Trans>Skip next scheduled date</Trans>
            </Button>
          )}
          {canBeCompleted && (
            <Button
              variant="bare"
              onPress={() => onScheduleAction('complete', selectedIds)}
            >
              <Trans>Mark as completed</Trans>
            </Button>
          )}
          <Button variant="bare" onPress={onViewSchedule}>
            <Trans>View schedule</Trans>
          </Button>
        </>
      )}
      {types.trans && (
        <Button variant="bare" onPress={onSelectAll}>
          <Trans>Select all</Trans>
        </Button>
      )}
      <Button
        variant="bare"
        onPress={() => dispatchSelected({ type: 'select-none' })}
      >
        <Trans>Clear</Trans>
      </Button>
    </View>
  );
}
