import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { HeldFigures, HeldRow } from '@actual-app/core/types/models';

import { FinancialText } from '#components/FinancialText';
import { useSyncedPref } from '#hooks/useSyncedPref';

import { describeHeld } from './heldMessages';
import { signedAmount } from './reviewQueueModel';
import { useIsTouch } from './useIsTouch';

type HeldReviewRowProps = {
  row: HeldRow;
  accountName: (id: string) => string;
  /** A date in the person's date format. */
  formatDate: (date: string) => string;
  format: (value: number) => string;
  isNarrow: boolean;
  /** Opens the budget row; absent when there is no row here to open. */
  onShow: (() => void) | null;
};

/**
 * One transaction bank sync holds back (DESIGN.md section 5): what it is
 * and where, why bank sync leaves it and what would let it through, and the
 * budget's figures beside the bank's. Nothing here writes; "Show
 * transaction" opens the row, where the user changes it themselves.
 */
export function HeldReviewRow({
  row,
  accountName,
  formatDate,
  format,
  isNarrow,
  onShow,
}: HeldReviewRowProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const { why, ends } = describeHeld(t, row);
  const [hideReconciled] = useSyncedPref(
    `hide-reconciled-${row.account ?? ''}`,
  );
  // On a wide screen "Show transaction" opens the account, which leaves
  // reconciled rows out when it hides them; a phone opens the row itself.
  const isHiddenThere =
    !isTouch &&
    !!onShow &&
    row.reason === 'locked' &&
    String(hideReconciled) === 'true';
  const title =
    row.kind === 'opening'
      ? t('Starting balance')
      : row.kind === 'removal'
        ? t('Removed by the bank')
        : row.bank?.payee || t('No payee');
  const account = row.account ? accountName(row.account) : null;

  function figures(label: string, value: HeldFigures | null, none: string) {
    return (
      <View
        style={{
          display: 'grid',
          // Label, date, amount: the same columns on every row.
          gridTemplateColumns: '48px minmax(0, 1fr) 90px',
          alignItems: 'baseline',
          columnGap: 8,
          whiteSpace: 'nowrap',
        }}
      >
        <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
          {label}
        </Text>
        {value ? (
          <>
            <Text
              style={{
                ...styles.tnum,
                fontSize: 12,
                color: theme.tableTextSubdued,
              }}
            >
              {formatDate(value.date)}
              {value.pending ? ` · ${t('pending')}` : ''}
            </Text>
            <FinancialText
              style={{
                ...styles.tnum,
                fontWeight: 500,
                textAlign: 'right',
                color: theme.tableText,
              }}
            >
              {signedAmount(value.amount, format)}
            </FinancialText>
          </>
        ) : (
          <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
            {none}
          </Text>
        )}
      </View>
    );
  }

  const who = (
    <View style={{ minWidth: 0, gap: 2 }}>
      <TextOneLine style={{ color: theme.tableText }}>{title}</TextOneLine>
      {account && (
        <TextOneLine style={{ fontSize: 12, color: theme.tableTextSubdued }}>
          {account}
        </TextOneLine>
      )}
    </View>
  );
  const reason = (
    <View style={{ minWidth: 0, gap: 2 }}>
      <Text style={{ fontSize: 13, color: theme.tableText }}>{why}</Text>
      <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
        {ends}
      </Text>
      {isHiddenThere && (
        <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
          {t(
            'Reconciled transactions are hidden in this account: choose Show reconciled transactions in its menu to see it.',
          )}
        </Text>
      )}
    </View>
  );
  const versions = (
    <View style={{ gap: 2, maxWidth: isNarrow ? 300 : undefined }}>
      {figures(t('Budget'), row.budget, t('not here'))}
      {figures(
        t('Bank'),
        row.bank,
        row.kind === 'removal' ? t('removed') : t('none'),
      )}
    </View>
  );
  const show = onShow && (
    <Button
      aria-label={t('Show transaction: {{title}}', {
        title,
        interpolation: { escapeValue: false },
      })}
      variant="normal"
      size={isTouch ? 'large' : 'small'}
      onPress={onShow}
    >
      <Trans>Show transaction</Trans>
    </Button>
  );

  return (
    <View
      role="listitem"
      style={{ borderBottom: `1px solid ${theme.tableBorder}` }}
    >
      {isNarrow ? (
        <View style={{ padding: '10px 10px', gap: 6 }}>
          {who}
          {reason}
          {versions}
          {show && <View style={{ alignItems: 'flex-start' }}>{show}</View>}
        </View>
      ) : (
        <View
          style={{
            display: 'grid',
            gridTemplateColumns:
              'minmax(0, 0.9fr) minmax(0, 1.6fr) 270px 140px',
            alignItems: 'center',
            columnGap: 16,
            padding: '8px 12px',
            minHeight: 52,
          }}
        >
          {who}
          {reason}
          {versions}
          <View style={{ alignItems: 'flex-end' }}>{show}</View>
        </View>
      )}
    </View>
  );
}
