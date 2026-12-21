import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { NewPaymentAnswer } from '@actual-app/core/shared/suggested-budget/models';

import { SortReasonText } from '#components/budget/setup/SortReasonText';
import { PrivateFigure } from '#components/PrivateFigure';

import { signedAmount } from './reviewQueueModel';
import { useIsTouch } from './useIsTouch';
import type { NewPayment } from './useNewPayments';

type NewPaymentRowProps = {
  item: NewPayment;
  /** A date in the person's date format. */
  formatDate: (date: string) => string;
  format: (value: number) => string;
  isBusy: boolean;
  onAnswer: (answer: NewPaymentAnswer) => void;
};

/**
 * One new payment that is not like the others: what it is and where it is
 * now, what it looks like and why, and the answers. None is applied until it
 * is pressed.
 */
export function NewPaymentRow({
  item,
  formatDate,
  format,
  isBusy,
  onAnswer,
}: NewPaymentRowProps) {
  const { t } = useTranslation();
  const isTouch = useIsTouch(true);
  const size = isTouch ? 'large' : 'small';
  const payee = item.payeeName || t('No payee');
  const amount = signedAmount(0 - item.amount, format);

  const answers: Array<{ answer: NewPaymentAnswer; label: string }> = [
    { answer: item.suggested, label: t('Move outside the month') },
    { answer: 'usual', label: t('Usual') },
    { answer: 'yearly', label: t('Every year') },
    { answer: 'dismissed', label: t('Dismiss') },
  ];

  return (
    <View
      role="listitem"
      style={{
        padding: '8px 10px',
        gap: 4,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 10,
        }}
      >
        <TextOneLine style={{ color: theme.tableText }}>{payee}</TextOneLine>
        <PrivateFigure
          style={{
            ...styles.tnum,
            fontWeight: 500,
            whiteSpace: 'nowrap',
            color: theme.numberNegative,
          }}
        >
          {amount}
        </PrivateFigure>
      </View>
      <Text
        style={{ ...styles.tnum, fontSize: 12, color: theme.tableTextSubdued }}
      >
        {formatDate(item.date)} · {item.categoryName}
      </Text>
      <Text style={{ fontSize: 13, lineHeight: 1.4 }}>
        <span style={{ color: theme.brand }}>
          {item.suggested === 'moved' ? (
            <Trans>Money moved</Trans>
          ) : (
            <Trans>Looks like a one-off</Trans>
          )}
        </span>{' '}
        <span style={{ fontSize: 12, color: theme.tableTextSubdued }}>
          <SortReasonText reason={item.reason} category={item.categoryName} />
        </span>
      </Text>
      <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>
        {answers.map(({ answer, label }) => (
          <Button
            key={answer}
            // Says which payment it acts on, for a screen reader moving
            // between buttons.
            aria-label={t('{{action}}: {{payee}}, {{amount}}', {
              action: label,
              payee,
              amount,
              interpolation: { escapeValue: false },
            })}
            variant={answer === item.suggested ? 'normal' : 'bare'}
            size={size}
            isDisabled={isBusy}
            onPress={() => onAnswer(answer)}
          >
            {label}
          </Button>
        ))}
      </View>
    </View>
  );
}
