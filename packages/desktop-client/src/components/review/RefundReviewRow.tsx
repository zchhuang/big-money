import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { RefundReviewItem } from '@actual-app/core/server/financial-sync/refunds';

import { PrivateFigure } from '#components/PrivateFigure';

import { describeRefundHeld, describeShare } from './refundMessages';
import { needsDecision } from './refundReviewModel';
import { signedAmount } from './reviewQueueModel';
import { useIsTouch } from './useIsTouch';

type RefundReviewRowProps = {
  item: RefundReviewItem;
  categoryName: (id: string) => string;
  /** A date in the person's date format. */
  formatDate: (date: string) => string;
  isNarrow: boolean;
  isBusy: boolean;
  format: (value: number) => string;
  onMatch: () => void;
  onReject: () => void;
};

/**
 * One refund or repayment in the review queue (DESIGN.md section 5): the
 * date the money came back, who paid it and the purchase it pays back, the
 * state or the decision it needs (in Bullion only when it waits for the
 * user), and the money in.
 */
export function RefundReviewRow({
  item,
  categoryName,
  formatDate,
  isNarrow,
  isBusy,
  format,
  onMatch,
  onReject,
}: RefundReviewRowProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const size = isTouch ? 'large' : 'small';
  const { state, entry, purchase, inflow } = item;
  const isRefund = entry.kind === 'refund';
  const payer = inflow.payee || t('No payee');
  const bought = purchase.payee || t('a purchase');

  // Each button says which match it acts on, for a screen reader moving
  // between buttons.
  const subject = t('{{payer}}, {{amount}}', {
    payer,
    amount: format(inflow.amount),
    interpolation: { escapeValue: false },
  });
  function named(action: string) {
    return t('{{action}}: {{subject}}', {
      action,
      subject,
      interpolation: { escapeValue: false },
    });
  }

  let prompt: string;
  if (state.kind === 'proposed') {
    prompt = isRefund ? t('? refund') : t('? pays back');
  } else if (state.kind === 'held') {
    prompt = describeRefundHeld(t, state.reason);
  } else {
    prompt = inflow.category
      ? t('in {{category}}', {
          category: categoryName(inflow.category),
          interpolation: { escapeValue: false },
        })
      : t('split like the purchase');
  }

  const promptText = (
    <Text
      style={{
        fontSize: 13,
        whiteSpace: 'nowrap',
        color: needsDecision(item) ? theme.brand : theme.tableTextSubdued,
      }}
    >
      {prompt}
    </Text>
  );

  const notOne = isRefund ? t('Not a refund') : t('Not a repayment');
  const reject = (
    <Button
      aria-label={named(notOne)}
      variant="bare"
      size={size}
      isDisabled={isBusy}
      onPress={onReject}
    >
      {notOne}
    </Button>
  );
  let actions = null;
  if (
    state.kind === 'proposed' ||
    (state.kind === 'held' && state.reason === 'categorized')
  ) {
    const match = state.kind === 'proposed' ? t('Match') : t('Match anyway');
    actions = (
      <>
        <Button
          aria-label={named(match)}
          variant="normal"
          size={size}
          isDisabled={isBusy}
          onPress={onMatch}
        >
          {match}
        </Button>
        {reject}
      </>
    );
  } else if (state.kind === 'held' && state.reason !== 'applied-on-its-way') {
    actions = reject;
  } else if (state.kind === 'applied') {
    actions = (
      <Button
        aria-label={named(t('Unmatch'))}
        variant="bare"
        size={size}
        isDisabled={isBusy}
        onPress={onReject}
      >
        <Trans>Unmatch</Trans>
      </Button>
    );
  }

  const decision = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        flexWrap: 'wrap',
        minWidth: 0,
      }}
    >
      {promptText}
      {actions && (
        <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>
          {actions}
        </View>
      )}
    </View>
  );

  const who = (
    <TextOneLine style={{ color: theme.tableText }}>{payer}</TextOneLine>
  );
  // The purchase it pays back: whose, when, how much, and what share.
  const values = {
    payee: bought,
    date: formatDate(purchase.date),
    amount: signedAmount(purchase.amount, format),
    share: describeShare(t, entry.share),
    interpolation: { escapeValue: false },
  };
  const meta = (
    <TextOneLine style={{ fontSize: 12, color: theme.tableTextSubdued }}>
      {isRefund
        ? t('refund of {{payee}} · {{date}} · {{amount}}', values)
        : t('{{share}} of {{payee}} · {{date}} · {{amount}}', values)}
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
      {formatDate(inflow.date)}
    </Text>
  );
  const amount = (
    <PrivateFigure
      style={{
        ...styles.tnum,
        fontWeight: 500,
        textAlign: 'right',
        whiteSpace: 'nowrap',
        color: theme.numberPositive,
      }}
    >
      {signedAmount(inflow.amount, format)}
    </PrivateFigure>
  );

  return (
    <View
      role="listitem"
      style={{ borderBottom: `1px solid ${theme.tableBorder}` }}
    >
      {isNarrow ? (
        <View style={{ padding: '8px 10px', gap: 4 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: 10,
            }}
          >
            {who}
            {amount}
          </View>
          <View style={{ flexDirection: 'row', gap: 6, minWidth: 0 }}>
            {date}
            <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
              ·
            </Text>
            {meta}
          </View>
          {decision}
        </View>
      ) : (
        <View
          style={{
            display: 'grid',
            gridTemplateColumns: '88px minmax(0, 1fr) minmax(0, 1.5fr) 120px',
            alignItems: 'center',
            columnGap: 12,
            padding: '6px 12px',
            minHeight: 44,
          }}
        >
          {date}
          <View style={{ minWidth: 0 }}>
            {who}
            {meta}
          </View>
          {decision}
          {amount}
        </View>
      )}
    </View>
  );
}
