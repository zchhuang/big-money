import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { isPaidBack, owedLeft } from '@actual-app/core/shared/money-owed';
import type { MoneyOwedItem } from '@actual-app/core/types/models';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';

type MoneyOwedRowProps = {
  item: MoneyOwedItem;
  isNarrow: boolean;
  format: (cents: number) => string;
  formatDate: (date: string) => string;
  onPaidBack: () => void;
  onEdit: () => void;
};

/**
 * One transaction someone owes back: when and where it was paid, how much of
 * it they owe and have paid, and what is left.
 */
export function MoneyOwedRow({
  item,
  isNarrow,
  format,
  formatDate,
  onPaidBack,
  onEdit,
}: MoneyOwedRowProps) {
  const { t } = useTranslation();
  const isDone = isPaidBack(item);
  const payee = item.payee || t('No payee');
  const via = item.method
    ? t('via {{method}}', {
        method: item.method,
        interpolation: { escapeValue: false },
      })
    : '';

  let detail: string;
  // The detail names amounts only when part was paid back or shared.
  let isDetailMoney = false;
  if (isDone) {
    detail = t('paid back {{date}} {{via}}', {
      date: item.repaid_date ? formatDate(item.repaid_date) : '',
      via,
      interpolation: { escapeValue: false },
    });
  } else if (item.repaid > 0) {
    isDetailMoney = true;
    detail = t('{{repaid}} of {{amount}} paid back {{via}}', {
      repaid: format(item.repaid),
      amount: format(item.amount),
      via,
      interpolation: { escapeValue: false },
    });
  } else if (item.amount !== Math.abs(item.transactionAmount)) {
    isDetailMoney = true;
    detail = t('their share of {{whole}}', {
      whole: format(Math.abs(item.transactionAmount)),
      interpolation: { escapeValue: false },
    });
  } else {
    detail = t('all of it');
  }

  detail = detail.trim();

  const subject = t('{{payee}}, {{date}}', {
    payee,
    date: formatDate(item.date),
    interpolation: { escapeValue: false },
  });
  const size = isNarrow ? 'large' : 'small';
  const actions = (
    <View style={{ flexDirection: 'row', gap: spacing.sm, flexShrink: 0 }}>
      {!isDone && (
        <Button
          variant="normal"
          size={size}
          aria-label={t('Paid back: {{subject}}', {
            subject,
            interpolation: { escapeValue: false },
          })}
          onPress={onPaidBack}
        >
          <Trans>Paid back</Trans>
        </Button>
      )}
      <Button
        variant="bare"
        size={size}
        aria-label={t('Edit: {{subject}}', {
          subject,
          interpolation: { escapeValue: false },
        })}
        onPress={onEdit}
      >
        <Trans>Edit</Trans>
      </Button>
    </View>
  );
  const figure = (
    <PrivacyFilter style={{ flexGrow: 0, flexShrink: 0 }}>
      <FinancialText
        style={{
          flexShrink: 0,
          textAlign: 'right',
          minWidth: 90,
          color: isDone ? theme.pageTextSubdued : theme.pageText,
        }}
      >
        {format(isDone ? item.amount : owedLeft(item))}
      </FinancialText>
    </PrivacyFilter>
  );
  const where = [formatDate(item.date), item.account].filter(Boolean);

  if (isNarrow) {
    return (
      <View
        data-testid="money-owed-row"
        style={{
          padding: `${spacing.md}px ${spacing.lg}px`,
          gap: spacing.xs,
          borderTop: `1px solid ${theme.tableBorder}`,
        }}
      >
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <TextOneLine style={{ flex: 1, fontWeight: 500 }}>
            {payee}
          </TextOneLine>
          {figure}
        </View>
        <PrivacyFilter activationFilters={[isDetailMoney]}>
          <TextOneLine style={{ color: theme.pageTextSubdued, fontSize: 13 }}>
            {[...where, detail].join(' · ')}
          </TextOneLine>
        </PrivacyFilter>
        <View style={{ marginTop: spacing.xs }}>{actions}</View>
      </View>
    );
  }

  return (
    <View
      data-testid="money-owed-row"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.lg,
        minHeight: 44,
        padding: `${spacing.xs}px ${spacing.lg}px`,
        borderTop: `1px solid ${theme.tableBorder}`,
      }}
    >
      <Text
        style={{
          width: 90,
          flexShrink: 0,
          color: theme.pageTextSubdued,
          fontSize: 13,
        }}
      >
        {formatDate(item.date)}
      </Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <TextOneLine style={{ fontWeight: 500 }}>{payee}</TextOneLine>
        <PrivacyFilter activationFilters={[isDetailMoney]}>
          <TextOneLine style={{ color: theme.pageTextSubdued, fontSize: 13 }}>
            {[item.account, detail].filter(Boolean).join(' · ')}
          </TextOneLine>
        </PrivacyFilter>
      </View>
      {figure}
      {actions}
    </View>
  );
}
