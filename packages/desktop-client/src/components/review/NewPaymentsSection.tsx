import { useEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { NewPaymentAnswer } from '@actual-app/core/shared/suggested-budget/models';

import { useUndo } from '#hooks/useUndo';

import { NewPaymentRow } from './NewPaymentRow';
import { useNewPayments } from './useNewPayments';
import type { NewPayment } from './useNewPayments';

type NewPaymentsSectionProps = {
  /** The accounts whose payments it lists; every account when null. */
  accountIds: readonly string[] | null;
  formatDate: (date: string) => string;
  format: (value: number) => string;
};

/**
 * New payments that are not like the others (L064, after budget setup): a
 * large one that looks like a one-off, or money moved to an account off
 * budget. Hidden while there is none.
 */
export function NewPaymentsSection({
  accountIds,
  formatDate,
  format,
}: NewPaymentsSectionProps) {
  const { t } = useTranslation();
  const { items, isBusy, problem, answer } = useNewPayments(accountIds);
  const { showUndoNotification } = useUndo();
  const listRef = useRef<HTMLDivElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  // Once an answered row is gone, focus goes to the one now in its place,
  // else to the message.
  const answered = useRef<{ id: string; index: number } | null>(null);
  useEffect(() => {
    const last = answered.current;
    if (!last || items.some(item => item.transactionId === last.id)) return;
    answered.current = null;
    const rows = listRef.current?.querySelectorAll('[role="listitem"]') ?? [];
    const row = rows[Math.min(last.index, rows.length - 1)];
    (row?.querySelector('button') ?? regionRef.current)?.focus();
  }, [items]);

  function describe(item: NewPayment, given: NewPaymentAnswer) {
    const payee = item.payeeName || t('No payee');
    const values = { payee, interpolation: { escapeValue: false } };
    switch (given) {
      case 'oneOff':
      case 'moved':
        return t('{{payee}} moved outside the month.', values);
      case 'usual':
        return t('{{payee}} is counted as usual.', values);
      case 'yearly':
        return t('{{payee}} is expected every year.', values);
      default:
        return t('{{payee}} left as it is.', values);
    }
  }

  async function onAnswer(item: NewPayment, given: NewPaymentAnswer) {
    const index = items.indexOf(item);
    if (await answer(item, given)) {
      answered.current = { id: item.transactionId, index };
      showUndoNotification({ message: describe(item, given) });
    }
  }

  const hasRows = items.length > 0;
  return (
    <View style={{ gap: 8, marginBottom: hasRows ? 18 : 0 }}>
      {hasRows && (
        <View style={{ gap: 2, padding: '12px 0 0' }}>
          <Text
            role="heading"
            aria-level={2}
            style={{ fontSize: 15, fontWeight: 600, color: theme.pageText }}
          >
            <Trans>Not like the others</Trans>
          </Text>
          <Text
            style={{
              ...styles.tnum,
              fontSize: 12,
              color: theme.pageTextSubdued,
            }}
          >
            {t('{{count}} payments to look at', {
              count: items.length,
              defaultValue_one: '{{count}} payment to look at',
            })}
          </Text>
        </View>
      )}
      <View
        innerRef={regionRef}
        tabIndex={-1}
        role="status"
        aria-live="polite"
        data-region="new-payments"
        style={{ fontSize: 13, outline: 'none', color: theme.errorText }}
      >
        {problem === 'changed'
          ? t('This payment changed in the meantime. Look again.')
          : problem === 'unavailable'
            ? t('That could not be saved. Try again.')
            : ''}
      </View>
      {hasRows && (
        <View
          innerRef={listRef}
          role="list"
          aria-label={t('Payments that are not like the others')}
          style={{
            border: `1px solid ${theme.tableBorder}`,
            borderRadius: 6,
            overflow: 'hidden',
            backgroundColor: theme.tableBackground,
          }}
        >
          {items.map(item => (
            <NewPaymentRow
              key={item.transactionId}
              item={item}
              formatDate={formatDate}
              format={format}
              isBusy={isBusy}
              onAnswer={given => void onAnswer(item, given)}
            />
          ))}
        </View>
      )}
    </View>
  );
}
