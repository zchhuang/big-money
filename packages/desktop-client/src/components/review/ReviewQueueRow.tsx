import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { ReviewQueueItem } from '@actual-app/core/server/categorization/app';

import { FinancialText } from '#components/FinancialText';
import { Checkbox } from '#components/forms';

import { hasSuggestion, signedAmount } from './reviewQueueModel';
import { useIsTouch } from './useIsTouch';

type ReviewQueueRowProps = {
  item: ReviewQueueItem;
  accountName: string;
  /** The date in the person's date format. */
  dateText: string;
  suggestedCategoryName: string | null;
  isFocused: boolean;
  isSelected: boolean;
  isNarrow: boolean;
  isBusy: boolean;
  format: (value: number) => string;
  /** The pointer went down on the row, before anything takes focus. */
  onPointAt: () => void;
  onFocus: () => void;
  /** `isRange` when Shift was held: every row from the last one selected. */
  onToggleSelect: (isRange: boolean) => void;
  onChooseCategory: () => void;
  /** Whether Categorize is working on this row. */
  isCategorizing: boolean;
  /** False while Categorize works, on this row or another. */
  canCategorize: boolean;
  /** Asks the AI about this row and applies its answer. */
  onCategorize: () => void;
  onAccept: () => void;
  onDismiss: () => void;
  onSplit: () => void;
  /**
   * "Pays back…": matches money in to the purchase it pays back. Absent
   * where it does not apply (money out, a split's part, no financial
   * server).
   */
  onPaysBack?: () => void;
  /** The table beside the lane points at this transaction. */
  isPaired?: boolean;
  /** The pointer came onto the row, or left it. */
  onHover?: (isOver: boolean) => void;
  /** Under the row: what Categorize did, a split editor or purchase picker. */
  children?: ReactNode;
};

/**
 * One row of the review queue (DESIGN.md section 5): date in Mono dim, payee
 * in Chalk, the category decision, and the signed amount in Mono. The
 * decision the row needs is the one place it uses Bullion.
 */
export function ReviewQueueRow({
  item,
  accountName,
  dateText,
  suggestedCategoryName,
  isFocused,
  isSelected,
  isNarrow,
  isBusy,
  format,
  onPointAt,
  onFocus,
  onToggleSelect,
  onChooseCategory,
  isCategorizing,
  canCategorize,
  onCategorize,
  onAccept,
  onDismiss,
  onSplit,
  onPaysBack,
  isPaired = false,
  onHover,
  children,
}: ReviewQueueRowProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const size = isTouch ? 'large' : 'small';
  const payee = item.merchant || t('No payee');
  const suggestion = hasSuggestion(item) ? item.suggestion : undefined;

  const amount = (
    <FinancialText
      style={{
        ...styles.tnum,
        fontWeight: 500,
        textAlign: 'right',
        whiteSpace: 'nowrap',
        color: item.amount < 0 ? theme.numberNegative : theme.numberPositive,
      }}
    >
      {signedAmount(item.amount, format)}
    </FinancialText>
  );

  const choice = suggestion ? (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minWidth: 0,
        flexWrap: isNarrow ? 'wrap' : 'nowrap',
      }}
    >
      <Button
        variant="bare"
        size={size}
        isDisabled={isBusy}
        onPress={onChooseCategory}
        aria-label={t('Suggested {{category}}. Choose another category', {
          category: suggestedCategoryName,
        })}
        style={{ minWidth: 0, justifyContent: 'flex-start' }}
      >
        <TextOneLine style={{ color: theme.tableText }}>
          {suggestedCategoryName}
        </TextOneLine>
      </Button>
      <Text
        title={suggestion.explanation}
        style={{ fontSize: 12, color: theme.tableTextSubdued, flexShrink: 0 }}
      >
        {suggestion.source === 'correction' ? (
          <Trans>from your corrections</Trans>
        ) : suggestion.source === 'rule' ? (
          <Trans>matches your rule</Trans>
        ) : suggestion.source === 'ai' ? (
          <Trans>suggested by AI</Trans>
        ) : (
          <Trans>suggested</Trans>
        )}
      </Text>
      <View style={{ flexDirection: 'row', gap: 4, flexShrink: 0 }}>
        <Button
          variant="normal"
          size={size}
          isDisabled={isBusy}
          onPress={onAccept}
        >
          <Trans>Accept</Trans>
        </Button>
        <Button
          variant="bare"
          size={size}
          isDisabled={isBusy}
          onPress={onDismiss}
        >
          <Trans>Dismiss</Trans>
        </Button>
      </View>
    </View>
  ) : (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        flexShrink: 0,
      }}
    >
      <Button
        variant="bare"
        size={size}
        isDisabled={isBusy}
        onPress={onChooseCategory}
        style={{ justifyContent: 'flex-start' }}
      >
        <Text style={{ ...styles.tnum, color: theme.brand, fontSize: 13 }}>
          <Trans>? needs category</Trans>
        </Text>
      </Button>
      <Button
        variant="normal"
        size={size}
        isDisabled={isBusy || !canCategorize}
        onPress={onCategorize}
        aria-label={t('Categorize {{payee}}', {
          payee,
          interpolation: { escapeValue: false },
        })}
      >
        {isCategorizing ? (
          <Trans>Categorizing…</Trans>
        ) : (
          <Trans>Categorize</Trans>
        )}
      </Button>
    </View>
  );

  const paysBackButton = onPaysBack && (
    <Button
      variant="bare"
      size={size}
      isDisabled={isBusy}
      onPress={onPaysBack}
      aria-label={t('Pays back…: {{payee}}', {
        payee,
        interpolation: { escapeValue: false },
      })}
    >
      <Trans>Pays back…</Trans>
    </Button>
  );
  // On desktop it follows the category decision; on phone it sits with
  // Split, the row's other way of saying where the money belongs.
  const decision =
    paysBackButton && !isNarrow ? (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          flexWrap: 'wrap',
          minWidth: 0,
        }}
      >
        {choice}
        {paysBackButton}
      </View>
    ) : (
      choice
    );

  const splitButton = !item.parentId && (
    <Button variant="bare" size={size} isDisabled={isBusy} onPress={onSplit}>
      <Trans>Split</Trans>
    </Button>
  );

  const meta = (
    <TextOneLine style={{ fontSize: 12, color: theme.tableTextSubdued }}>
      {accountName}
      {item.parentId ? ` · ${t('part of a split')}` : ''}
    </TextOneLine>
  );

  const date = (
    <Text
      style={{
        ...styles.tnum,
        fontSize: 12,
        color: theme.tableTextSubdued,
        whiteSpace: 'nowrap',
      }}
    >
      {dateText}
    </Text>
  );

  const checkbox = (
    <View
      onMouseDown={event => {
        // Shift would also mark the text between the two clicks.
        if (event.shiftKey) event.preventDefault();
      }}
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        width: isTouch ? 40 : 24,
        minHeight: isTouch ? 40 : 24,
        flexShrink: 0,
      }}
    >
      <Checkbox
        checked={isSelected}
        onChange={({ nativeEvent }) =>
          onToggleSelect(
            nativeEvent instanceof MouseEvent && nativeEvent.shiftKey,
          )
        }
        aria-label={t('Select {{payee}}', { payee })}
        style={{ marginRight: 0 }}
      />
    </View>
  );

  return (
    <View
      id={`review-row-${item.id}`}
      role="option"
      aria-selected={isSelected}
      data-focused={isFocused || undefined}
      data-paired={isPaired || undefined}
      onPointerDownCapture={onPointAt}
      onPointerEnter={() => onHover?.(true)}
      onPointerLeave={() => onHover?.(false)}
      onClick={onFocus}
      style={{
        borderBottom: `1px solid ${theme.tableBorder}`,
        backgroundColor: isSelected
          ? theme.tableRowBackgroundHighlight
          : theme.tableBackground,
        // The keyboard cursor: a 1px Bullion ring that does not shift text.
        // The same ring marks the row the table points at, so the two read
        // as one transaction.
        boxShadow:
          isFocused || isPaired ? `inset 0 0 0 1px ${theme.brand}` : undefined,
      }}
    >
      {isNarrow ? (
        <View
          style={{ flexDirection: 'row', padding: '8px 10px 8px 0', gap: 4 }}
        >
          {checkbox}
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 10,
              }}
            >
              <TextOneLine
                style={{ color: theme.tableText, fontSize: isTouch ? 15 : 14 }}
              >
                {payee}
              </TextOneLine>
              {amount}
            </View>
            <View style={{ flexDirection: 'row', gap: 6, minWidth: 0 }}>
              {date}
              <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
                ·
              </Text>
              {meta}
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
              }}
            >
              {decision}
              <View style={{ flexDirection: 'row', gap: 4, flexShrink: 0 }}>
                {paysBackButton}
                {splitButton}
              </View>
            </View>
          </View>
        </View>
      ) : (
        <View
          style={{
            display: 'grid',
            gridTemplateColumns:
              '24px 88px minmax(0, 1fr) minmax(0, 1.3fr) 120px 56px',
            alignItems: 'center',
            columnGap: 12,
            padding: '6px 12px 6px 8px',
            minHeight: 44,
          }}
        >
          {checkbox}
          {date}
          <View style={{ minWidth: 0 }}>
            <TextOneLine style={{ color: theme.tableText }}>
              {payee}
            </TextOneLine>
            {meta}
          </View>
          {decision}
          {amount}
          <View style={{ alignItems: 'flex-end' }}>{splitButton}</View>
        </View>
      )}
      {children}
    </View>
  );
}
