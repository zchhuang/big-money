import React from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { mergeProps } from 'react-aria';
import type { ListBoxItemRenderProps } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgSplit } from '@actual-app/components/icons/v0';
import {
  SvgArrowsSynchronize,
  SvgCalendar3,
  SvgCheckCircle1,
  SvgLockClosed,
} from '@actual-app/components/icons/v2';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { isPreviewId } from '@actual-app/core/shared/transactions';
import { integerToCurrency } from '@actual-app/core/shared/util';
import type { IntegerAmount } from '@actual-app/core/shared/util';
import type {
  AccountEntity,
  TransactionEntity,
} from '@actual-app/core/types/models';
import {
  PressResponder,
  useLongPress,
  usePress,
} from '@react-aria/interactions';

import { TransferDirectionIcon } from '#components/common/TransferDirectionIcon';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { CategoryToCheck } from '#components/transactions/table/CategoryToCheck';
import { ClearedMark } from '#components/transactions/table/ClearedMark';
import { shortDay } from '#components/transactions/table/dayLabel';
import { useSuggestedCategory } from '#components/transactions/table/SuggestedCategories';
import { useAccount } from '#hooks/useAccount';
import { useCachedSchedules } from '#hooks/useCachedSchedules';
import { useCategories } from '#hooks/useCategories';
import { useDisplayPayee } from '#hooks/useDisplayPayee';
import { useLocale } from '#hooks/useLocale';
import { usePayee } from '#hooks/usePayee';
import { useOwedLabel } from '#money-owed/useOwedLabel';
import { NotesTagFormatter } from '#notes/NotesTagFormatter';
import { useSelector } from '#redux';
import { formatSignedAmount } from '#util/formatSignedAmount';

import { lookupName, Status } from './TransactionEdit';

export const ROW_HEIGHT = 60;

const iconStyle: CSSProperties = {
  flexShrink: 0,
  width: 12,
  height: 12,
  marginRight: 5,
  color: theme.pageTextSubdued,
};

type TransactionListItemProps = ListBoxItemRenderProps & {
  transaction?: TransactionEntity;
  /** Says whose it is. */
  showAccount?: boolean;
  /** Says when, for a row that is under no day. */
  showDate?: boolean;
  showRunningBalance?: boolean;
  runningBalance?: IntegerAmount;
  isReconciling?: boolean;
  onPress: (transaction: TransactionEntity) => void;
  onLongPress: (transaction: TransactionEntity) => void;
  onToggleCleared?: (transaction: TransactionEntity) => void;
};

export function TransactionListItem({
  showAccount = false,
  showDate = false,
  showRunningBalance,
  runningBalance,
  isReconciling = false,
  onPress,
  onLongPress,
  onToggleCleared,
  transaction,
  ...itemProps
}: TransactionListItemProps) {
  const { t } = useTranslation();
  const { data: { list: categories } = { list: [] } } = useCategories();

  const { data: payee } = usePayee(transaction?.payee);
  const displayPayee = useDisplayPayee({ transaction });

  const account = useAccount(transaction?.account || '');
  const transferAccount = useAccount(payee?.transfer_acct || '');
  const isPreview = isPreviewId(transaction?.id || '');
  const { schedules = [] } = useCachedSchedules();
  const locale = useLocale();
  const suggestedCategory = useSuggestedCategory(transaction?.id ?? '');
  const owedLabel = useOwedLabel(transaction?.id);

  const newTransactions = useSelector(
    state => state.transactions.newTransactions,
  );

  const { longPressProps } = useLongPress({
    accessibilityDescription: 'Long press to select multiple transactions',
    onLongPress: () => {
      if (isPreview) {
        return;
      }

      onLongPress(transaction!);
    },
  });

  const { pressProps } = usePress({
    onPress: () => {
      onPress(transaction!);
    },
  });

  if (!transaction) {
    return null;
  }

  const {
    id,
    amount,
    category: categoryId,
    cleared: isCleared,
    reconciled: isReconciled,
    pending: isPending,
    is_parent: isParent,
    is_child: isChild,
    notes,
    forceUpcoming,
    schedule: scheduleId,
  } = transaction;

  const schedule = scheduleId
    ? schedules.find(s => s.id === scheduleId)
    : undefined;
  const displayedNotes = notes || (isPreview ? schedule?.name : undefined);

  const previewStatus = forceUpcoming ? 'upcoming' : categoryId;

  const isAdded = newTransactions.includes(id);
  const categoryName = lookupName(categories, categoryId);
  const specialCategory = account?.offbudget
    ? t('Off budget')
    : transferAccount && !transferAccount.offbudget
      ? t('Transfer')
      : isParent
        ? t('Split')
        : null;

  const isMoved = !!transferAccount;
  const details: ReactNode[] = [];
  if (showDate) details.push(shortDay(transaction.date, locale));
  if (isPreview) {
    details.push(
      <Status status={previewStatus} isSplit={isParent || isChild} />,
    );
  } else if (specialCategory || categoryName) {
    details.push(specialCategory || categoryName);
  } else if (suggestedCategory) {
    details.push(
      <span style={{ color: theme.formInputTextHighlight }}>
        <CategoryToCheck name={suggestedCategory} />
      </span>,
    );
  } else {
    details.push(
      <span style={{ color: theme.formInputTextHighlight }}>
        {t('? needs category')}
      </span>,
    );
  }
  if (showAccount && account) details.push(account.name);
  if (isPending) details.push(<em>{t('pending')}</em>);
  if (owedLabel) details.push(owedLabel);
  if (displayedNotes) {
    details.push(<NotesTagFormatter notes={displayedNotes} />);
  }

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'stretch',
        width: '100%',
        height: ROW_HEIGHT,
        overflow: 'hidden',
        borderBottom: `1px solid ${theme.tableBorder}`,
        ...(isPreview
          ? {
              backgroundColor: theme.tableRowHeaderBackground,
            }
          : {
              backgroundColor: theme.tableBackground,
            }),
      }}
    >
      {itemProps.isSelected && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            zIndex: 1,
            width: 3,
            backgroundColor: theme.brand,
          }}
        />
      )}
      <PressResponder {...mergeProps(pressProps, longPressProps)}>
        <Button
          {...itemProps}
          style={{
            userSelect: 'none',
            height: '100%',
            flex: 1,
            borderRadius: 0,
            borderWidth: 0,
            ...(isReconciling && { paddingRight: 0 }),
            ...(isPreview
              ? {
                  backgroundColor: theme.tableRowHeaderBackground,
                }
              : {
                  backgroundColor: theme.tableBackground,
                }),
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              flex: 1,
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: `0 ${isReconciling ? 0 : 6}px 0 6px`,
            }}
          >
            <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <PayeeIcons
                  transaction={transaction}
                  transferAccount={transferAccount}
                />
                {(isParent || isChild) && <SvgSplit style={iconStyle} />}
                <TextOneLine
                  style={{
                    fontSize: 15,
                    fontWeight: isAdded ? '600' : '400',
                    color:
                      isPreview || !displayPayee
                        ? theme.pageTextSubdued
                        : theme.pageText,
                    ...(!displayPayee && { fontStyle: 'italic' }),
                  }}
                >
                  {displayPayee || t('(No payee)')}
                </TextOneLine>
              </View>
              <TextOneLine
                style={{
                  fontSize: 12,
                  textAlign: 'left',
                  color: theme.pageTextSubdued,
                }}
              >
                {details.map((detail, index) => (
                  <span key={index} style={{ marginRight: spacing.sm }}>
                    {detail}
                  </span>
                ))}
              </TextOneLine>
            </View>
            <View
              style={{ gap: 3, alignItems: 'flex-end', marginLeft: spacing.sm }}
            >
              <PrivacyFilter style={{ flexGrow: 0 }}>
                <Text
                  style={{
                    ...styles.tnum,
                    fontSize: 15,
                    color: isPreview
                      ? theme.pageTextSubdued
                      : isMoved || amount === 0
                        ? theme.pageText
                        : amount < 0
                          ? theme.numberNegative
                          : theme.numberPositive,
                  }}
                >
                  {formatSignedAmount(amount)}
                </Text>
              </PrivacyFilter>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: spacing.xs,
                  minHeight: 15,
                }}
              >
                {showRunningBalance && runningBalance !== undefined && (
                  <PrivacyFilter style={{ flexGrow: 0 }}>
                    <Text
                      style={{
                        ...styles.tnum,
                        fontSize: 12,
                        color: theme.pageTextSubdued,
                      }}
                    >
                      {integerToCurrency(runningBalance)}
                    </Text>
                  </PrivacyFilter>
                )}
                {!isReconciling && !isPreview && (
                  <ClearedMark
                    status={
                      isReconciled
                        ? 'reconciled'
                        : isPending
                          ? 'bank-pending'
                          : isCleared
                            ? 'cleared'
                            : null
                    }
                  />
                )}
              </View>
            </View>
          </View>
        </Button>
      </PressResponder>
      {isReconciling &&
        !isPreview &&
        (isChild ? (
          <View
            style={{
              width: 32,
              flexShrink: 0,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <ClearedStatusIcon
              isReconciled={isReconciled}
              isCleared={isCleared}
            />
          </View>
        ) : (
          <Button
            variant="bare"
            aria-label={
              isReconciled
                ? t('Unlock reconciled transaction')
                : isCleared
                  ? t('Unclear transaction')
                  : t('Clear transaction')
            }
            style={{
              width: 32,
              height: '100%',
              flexShrink: 0,
              borderRadius: 0,
            }}
            onPress={() => onToggleCleared?.(transaction)}
          >
            <ClearedStatusIcon
              isReconciled={isReconciled}
              isCleared={isCleared}
            />
          </Button>
        ))}
    </View>
  );
}

type ClearedStatusIconProps = {
  isReconciled?: boolean;
  isCleared?: boolean;
};

function ClearedStatusIcon({
  isReconciled,
  isCleared,
}: ClearedStatusIconProps) {
  return isReconciled ? (
    <SvgLockClosed
      style={{
        width: 13,
        height: 13,
        color: theme.noticeTextLight,
      }}
    />
  ) : (
    <SvgCheckCircle1
      style={{
        width: 13,
        height: 13,
        color: isCleared ? theme.noticeTextLight : theme.pageTextSubdued,
      }}
    />
  );
}

type PayeeIconsProps = {
  transaction: TransactionEntity;
  transferAccount?: AccountEntity;
};

function PayeeIcons({ transaction, transferAccount }: PayeeIconsProps) {
  const { schedule: scheduleId } = transaction;
  const { isLoading: isSchedulesLoading, schedules = [] } =
    useCachedSchedules();
  const schedule = schedules.find(s => s.id === scheduleId);
  const isScheduleRecurring =
    schedule &&
    schedule._date &&
    typeof schedule._date === 'object' &&
    !!schedule._date.frequency;

  if (isSchedulesLoading) {
    return null;
  }

  return (
    <>
      {schedule &&
        (isScheduleRecurring ? (
          <SvgArrowsSynchronize style={iconStyle} />
        ) : (
          <SvgCalendar3 style={iconStyle} />
        ))}
      {transferAccount && (
        <TransferDirectionIcon
          isDeposit={transaction.amount > 0}
          style={iconStyle}
        />
      )}
    </>
  );
}
