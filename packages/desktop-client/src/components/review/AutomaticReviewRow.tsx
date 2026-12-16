import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { AutomaticItem } from '@actual-app/core/server/categorization/app';

import { FinancialText } from '#components/FinancialText';

import { signedAmount } from './reviewQueueModel';

type AutomaticReviewRowProps = {
  item: AutomaticItem;
  accountName: string;
  categoryName: string | null;
  dateText: string;
  format: (value: number) => string;
  isNarrow: boolean;
  isBusy: boolean;
  onUndo: () => void;
};

/** One transaction that was categorized automatically, with its Undo. */
export function AutomaticReviewRow({
  item,
  accountName,
  categoryName,
  dateText,
  format,
  isNarrow,
  isBusy,
  onUndo,
}: AutomaticReviewRowProps) {
  const { t } = useTranslation();
  const payee = item.payee || t('No payee');
  const subdued = { fontSize: 12, color: theme.tableTextSubdued };
  return (
    <View
      role="listitem"
      style={{
        display: 'grid',
        gridTemplateColumns: isNarrow
          ? 'minmax(0, 1fr) auto auto'
          : '100px minmax(0, 1.4fr) minmax(0, 1fr) 110px 70px',
        alignItems: 'center',
        columnGap: isNarrow ? 10 : 16,
        padding: isNarrow ? '10px' : '6px 12px',
        minHeight: 44,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      {!isNarrow && (
        <Text style={{ ...styles.tnum, ...subdued, fontSize: 13 }}>
          {dateText}
        </Text>
      )}
      <View style={{ minWidth: 0, gap: 2 }}>
        <TextOneLine style={{ color: theme.tableText }}>{payee}</TextOneLine>
        <TextOneLine style={subdued}>
          {isNarrow ? `${dateText} · ${accountName}` : accountName}
        </TextOneLine>
        {isNarrow && (
          <TextOneLine style={{ fontSize: 13, color: theme.tableText }}>
            {categoryName}
          </TextOneLine>
        )}
      </View>
      {!isNarrow && (
        <TextOneLine style={{ color: theme.tableText }}>
          {categoryName}
        </TextOneLine>
      )}
      <FinancialText
        style={{
          ...styles.tnum,
          fontWeight: 500,
          textAlign: 'right',
          color: theme.tableText,
        }}
      >
        {signedAmount(item.amount, format)}
      </FinancialText>
      <Button
        variant="bare"
        size={isNarrow ? 'large' : 'small'}
        aria-label={t('Undo: {{payee}}', { payee })}
        isDisabled={isBusy}
        onPress={onUndo}
      >
        <Trans>Undo</Trans>
      </Button>
    </View>
  );
}
