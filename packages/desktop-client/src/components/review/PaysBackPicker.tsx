import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import type { RefundCandidate } from '@actual-app/core/server/financial-sync/refunds';
import { PICK_WINDOW_DAYS } from '@actual-app/core/shared/refunds';

import { FinancialText } from '#components/FinancialText';

import { describeRefundNotice, describeShare } from './refundMessages';
import { signedAmount } from './reviewQueueModel';
import { useIsTouch } from './useIsTouch';

/** How many purchases the picker lists, best fit first. */
const SHOWN = 8;

type PaysBackPickerProps = {
  inflowId: string;
  /** The money in, to say what was looked for when nothing fits. */
  amount: number;
  formatDate: (date: string) => string;
  format: (value: number) => string;
  isNarrow: boolean;
  isBusy: boolean;
  onPick: (purchaseId: string) => void;
  onCancel: () => void;
};

/**
 * "Pays back…" (W2.2 slice 2): the purchases a bank inflow in the queue
 * could pay back, inline under its row like a split. The whole purchase
 * and even shares come first. Picking one matches them, and the inflow
 * takes the purchase's category.
 */
export function PaysBackPicker({
  inflowId,
  amount,
  formatDate,
  format,
  isNarrow,
  isBusy,
  onPick,
  onCancel,
}: PaysBackPickerProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const size = isTouch ? 'large' : 'small';
  const [found, setFound] = useState<
    | { kind: 'loading' }
    | { kind: 'list'; candidates: RefundCandidate[] }
    | { kind: 'problem'; error: string }
  >({ kind: 'loading' });

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const result = await send('financial-refund-candidates', { inflowId });
        if (!current) return;
        setFound(
          'error' in result
            ? { kind: 'problem', error: result.error }
            : { kind: 'list', candidates: result.data.slice(0, SHOWN) },
        );
      } catch {
        if (current) setFound({ kind: 'problem', error: 'unavailable' });
      }
    })();
    return () => {
      current = false;
    };
  }, [inflowId]);

  const title = t('Which purchase does this pay back?');
  let body;
  if (found.kind === 'loading') {
    body = (
      <Text style={{ color: theme.pageTextSubdued }}>
        <Trans>Looking for purchases…</Trans>
      </Text>
    );
  } else if (found.kind === 'problem') {
    body = (
      <Text style={{ color: theme.errorText }}>
        {describeRefundNotice(t, { kind: 'problem', error: found.error })}
      </Text>
    );
  } else if (found.candidates.length === 0) {
    body = (
      <Text style={{ color: theme.pageTextSubdued }}>
        {t(
          'No bank purchase of {{amount}} or more in the {{days}} days before it.',
          {
            amount: format(Math.abs(amount)),
            days: PICK_WINDOW_DAYS,
            interpolation: { escapeValue: false },
          },
        )}
      </Text>
    );
  } else {
    body = (
      <View
        style={{
          border: `1px solid ${theme.tableBorder}`,
          borderRadius: 6,
          overflow: 'hidden',
        }}
      >
        {found.candidates.map(candidate => {
          const { purchase } = candidate;
          const payee = purchase.payee || t('No payee');
          return (
            <View
              key={candidate.canonicalId}
              style={{
                display: 'grid',
                gridTemplateColumns: isNarrow
                  ? 'minmax(0, 1fr) auto'
                  : '88px minmax(0, 1fr) 72px 110px auto',
                alignItems: 'center',
                columnGap: 12,
                rowGap: 2,
                padding: isNarrow ? '8px 10px' : '4px 12px',
                minHeight: isNarrow ? 44 : 36,
                borderBottom: `1px solid ${theme.tableBorder}`,
              }}
            >
              {!isNarrow && (
                <Text
                  style={{
                    ...styles.tnum,
                    fontSize: 12,
                    color: theme.tableTextSubdued,
                  }}
                >
                  {formatDate(purchase.date)}
                </Text>
              )}
              <View style={{ minWidth: 0 }}>
                <TextOneLine style={{ color: theme.tableText }}>
                  {payee}
                </TextOneLine>
                {isNarrow && (
                  <Text
                    style={{
                      ...styles.tnum,
                      fontSize: 12,
                      color: theme.tableTextSubdued,
                    }}
                  >
                    {formatDate(purchase.date)} ·{' '}
                    {signedAmount(purchase.amount, format)} ·{' '}
                    {describeShare(t, candidate.share)}
                  </Text>
                )}
              </View>
              {!isNarrow && (
                <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
                  {describeShare(t, candidate.share)}
                </Text>
              )}
              {!isNarrow && (
                <FinancialText
                  style={{
                    ...styles.tnum,
                    textAlign: 'right',
                    whiteSpace: 'nowrap',
                    color: theme.numberNegative,
                  }}
                >
                  {signedAmount(purchase.amount, format)}
                </FinancialText>
              )}
              <Button
                aria-label={t('Match: {{payee}}, {{date}}, {{amount}}', {
                  payee,
                  date: formatDate(purchase.date),
                  amount: signedAmount(purchase.amount, format),
                  interpolation: { escapeValue: false },
                })}
                variant="normal"
                size={size}
                isDisabled={isBusy}
                onPress={() => onPick(purchase.id)}
              >
                <Trans>Match</Trans>
              </Button>
            </View>
          );
        })}
      </View>
    );
  }

  return (
    <View
      role="group"
      aria-label={title}
      // Clicks inside stay here, not on the row's cursor.
      onClick={event => event.stopPropagation()}
      style={{
        gap: 8,
        padding: isNarrow ? '4px 10px 12px' : '4px 12px 12px 48px',
      }}
    >
      <Text style={{ fontSize: 13, color: theme.pageText }}>{title}</Text>
      {body}
      <View style={{ flexDirection: 'row' }}>
        <Button variant="bare" size={size} onPress={onCancel}>
          <Trans>Cancel</Trans>
        </Button>
      </View>
    </View>
  );
}
