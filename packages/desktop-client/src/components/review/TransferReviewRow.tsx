import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { TransferReviewItem } from '@actual-app/core/server/financial-sync/transfers';

import { FinancialText } from '#components/FinancialText';

import { describeHeldReason } from './transferMessages';
import { needsDecision } from './transferReviewModel';

type TransferReviewRowProps = {
  item: TransferReviewItem;
  accountName: (id: string) => string;
  /** The date of the money's arrival, in the person's date format. */
  dateText: string;
  isNarrow: boolean;
  isBusy: boolean;
  format: (value: number) => string;
  onLink: () => void;
  onReject: () => void;
  onCategorizeBoth: () => void;
  onDeleteBoth: () => void;
};

/**
 * One transfer in the review queue (DESIGN.md section 5): the date, the two
 * accounts the money moved between and what the bank called each side, the
 * state or the decision it needs (in Bullion only when it waits for the
 * user), and the amount moved.
 */
export function TransferReviewRow({
  item,
  accountName,
  dateText,
  isNarrow,
  isBusy,
  format,
  onLink,
  onReject,
  onCategorizeBoth,
  onDeleteBoth,
}: TransferReviewRowProps) {
  const { t } = useTranslation();
  const size = isNarrow ? 'large' : 'small';
  const { state } = item;
  const from = accountName(item.out.account);
  const to = accountName(item.in.account);
  const descriptions = [
    ...new Set(
      [item.out.description, item.in.description].filter(
        (d): d is string => !!d,
      ),
    ),
  ].join(' · ');

  // Each button says which transfer it acts on, for a screen reader moving
  // between buttons.
  const subject = t('{{accounts}}, {{amount}}', {
    accounts: from === to ? from : `${from} → ${to}`,
    amount: format(Math.abs(item.in.amount)),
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
  if (state.kind === 'proposed') prompt = t('? transfer');
  else if (state.kind === 'same-account') prompt = t('? within one account');
  else if (state.kind === 'held') prompt = describeHeldReason(t, state.reason);
  else prompt = t('linked automatically');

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

  const reject = (
    <Button
      aria-label={named(t('Not a transfer'))}
      variant="bare"
      size={size}
      isDisabled={isBusy}
      onPress={onReject}
    >
      <Trans>Not a transfer</Trans>
    </Button>
  );
  let actions = null;
  if (state.kind === 'proposed') {
    actions = (
      <>
        <Button
          aria-label={named(t('Link'))}
          variant="normal"
          size={size}
          isDisabled={isBusy}
          onPress={onLink}
        >
          <Trans>Link</Trans>
        </Button>
        {reject}
      </>
    );
  } else if (state.kind === 'same-account') {
    actions = (
      <>
        <Button
          aria-label={named(t('Categorize both'))}
          variant="normal"
          size={size}
          isDisabled={isBusy}
          onPress={onCategorizeBoth}
        >
          <Trans>Categorize both</Trans>
        </Button>
        <Button
          aria-label={named(t('Delete both'))}
          variant="bare"
          size={size}
          isDisabled={isBusy}
          onPress={onDeleteBoth}
        >
          <Trans>Delete both</Trans>
        </Button>
        {reject}
      </>
    );
  } else if (state.kind === 'held' && state.reason === 'categorized') {
    actions = (
      <>
        <Button
          aria-label={named(t('Link anyway'))}
          variant="normal"
          size={size}
          isDisabled={isBusy}
          onPress={onLink}
        >
          <Trans>Link anyway</Trans>
        </Button>
        {reject}
      </>
    );
  } else if (state.kind === 'held' && state.reason !== 'link-on-its-way') {
    actions = reject;
  } else if (state.kind === 'linked') {
    actions = (
      <Button
        aria-label={named(t('Unlink'))}
        variant="bare"
        size={size}
        isDisabled={isBusy}
        onPress={onReject}
      >
        <Trans>Unlink</Trans>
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

  const accounts = (
    <TextOneLine style={{ color: theme.tableText }}>
      {from === to
        ? from
        : t('{{from}} → {{to}}', {
            from,
            to,
            interpolation: { escapeValue: false },
          })}
    </TextOneLine>
  );
  const meta = descriptions && (
    <TextOneLine style={{ fontSize: 12, color: theme.tableTextSubdued }}>
      {descriptions}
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
  // The amount moved: a transfer is neither money in nor money out.
  const amount = (
    <FinancialText
      style={{
        ...styles.tnum,
        fontWeight: 500,
        textAlign: 'right',
        whiteSpace: 'nowrap',
        color: theme.tableText,
      }}
    >
      {format(Math.abs(item.in.amount))}
    </FinancialText>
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
            {accounts}
            {amount}
          </View>
          <View style={{ flexDirection: 'row', gap: 6, minWidth: 0 }}>
            {date}
            {meta && (
              <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
                ·
              </Text>
            )}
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
            {accounts}
            {meta}
          </View>
          {decision}
          {amount}
        </View>
      )}
    </View>
  );
}
