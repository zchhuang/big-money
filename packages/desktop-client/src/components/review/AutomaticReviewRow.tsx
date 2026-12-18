import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { AutomaticItem } from '@actual-app/core/server/categorization/app';

import { FinancialText } from '#components/FinancialText';

import { appliedReason } from './appliedMessages';
import { signedAmount } from './reviewQueueModel';
import { useIsTouch } from './useIsTouch';

type AutomaticReviewRowProps = {
  item: AutomaticItem;
  accountName: string;
  categoryName: string | null;
  dateText: string;
  format: (value: number) => string;
  isNarrow: boolean;
  isBusy: boolean;
  /** The keyboard cursor is on this row. */
  isFocused: boolean;
  onFocus: () => void;
  onChange: () => void;
  onUndo: () => void;
  onConfirm: () => void;
};

/**
 * One transaction categorized without anyone seeing it, with why: change its
 * category, undo it, or say it looks right.
 */
export function AutomaticReviewRow({
  item,
  accountName,
  categoryName,
  dateText,
  format,
  isNarrow,
  isBusy,
  isFocused,
  onFocus,
  onChange,
  onUndo,
  onConfirm,
}: AutomaticReviewRowProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const payee = item.payee || t('No payee');
  const size = isTouch ? 'large' : 'small';
  const reason = appliedReason(t, item);
  const subdued = { fontSize: 12, color: theme.tableTextSubdued };

  const category = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minWidth: 0,
      }}
    >
      <Button
        variant="bare"
        size={size}
        isDisabled={isBusy}
        onPress={onChange}
        aria-label={t('{{category}} for {{payee}}. Change category', {
          category: categoryName ?? '',
          payee,
        })}
        style={{ minWidth: 0, justifyContent: 'flex-start' }}
      >
        <TextOneLine style={{ color: theme.tableText }}>
          {categoryName}
        </TextOneLine>
      </Button>
      {reason && (
        <TextOneLine style={{ ...subdued, flexShrink: 1, minWidth: 0 }}>
          {reason}
        </TextOneLine>
      )}
    </View>
  );

  const amount = (
    <FinancialText
      style={{
        ...styles.tnum,
        fontWeight: 500,
        textAlign: 'right',
        // As in the queue: money that moved, by its direction.
        color: item.amount < 0 ? theme.numberNegative : theme.numberPositive,
        whiteSpace: 'nowrap',
      }}
    >
      {signedAmount(item.amount, format)}
    </FinancialText>
  );

  const actions = (
    <View style={{ flexDirection: 'row', gap: 4, flexShrink: 0 }}>
      <Button
        variant="normal"
        size={size}
        aria-label={t('Looks right: {{payee}}', { payee })}
        isDisabled={isBusy}
        onPress={onConfirm}
      >
        <Trans>Looks right</Trans>
      </Button>
      <Button
        variant="bare"
        size={size}
        aria-label={t('Undo: {{payee}}', { payee })}
        isDisabled={isBusy}
        onPress={onUndo}
      >
        <Trans>Undo</Trans>
      </Button>
    </View>
  );

  return (
    <View
      id={`applied-row-${item.id}`}
      role="option"
      aria-selected={isFocused}
      data-focused={isFocused || undefined}
      onClick={onFocus}
      style={{
        borderBottom: `1px solid ${theme.tableBorder}`,
        // The keyboard cursor: a 1px Bullion ring that does not shift text.
        boxShadow: isFocused ? `inset 0 0 0 1px ${theme.brand}` : undefined,
      }}
    >
      {isNarrow ? (
        <View style={{ padding: '10px', gap: 4 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: 10,
            }}
          >
            <TextOneLine style={{ color: theme.tableText, fontSize: 15 }}>
              {payee}
            </TextOneLine>
            {amount}
          </View>
          <TextOneLine style={subdued}>
            {dateText} · {accountName}
          </TextOneLine>
          {category}
          {actions}
        </View>
      ) : (
        <View
          style={{
            display: 'grid',
            gridTemplateColumns:
              '88px minmax(0, 1fr) minmax(0, 1.3fr) 110px auto',
            alignItems: 'center',
            columnGap: 12,
            padding: '6px 12px',
            minHeight: 44,
          }}
        >
          <Text style={{ ...styles.tnum, ...subdued, whiteSpace: 'nowrap' }}>
            {dateText}
          </Text>
          <View style={{ minWidth: 0 }}>
            <TextOneLine style={{ color: theme.tableText }}>
              {payee}
            </TextOneLine>
            <TextOneLine style={subdued}>{accountName}</TextOneLine>
          </View>
          {category}
          {amount}
          {actions}
        </View>
      )}
    </View>
  );
}
