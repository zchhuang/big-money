import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { HeldRow } from '@actual-app/core/types/models';

import { useNavigate } from '#hooks/useNavigate';

import { describeCheckedAt, describeHeldProblem } from './heldMessages';
import { HeldReviewRow } from './HeldReviewRow';
import type { useHeldReview } from './useHeldReview';
import { useIsTouch } from './useIsTouch';

type HeldReview = ReturnType<typeof useHeldReview>;

type HeldReviewSectionProps = {
  held: HeldReview;
  accountName: (id: string) => string;
  formatDate: (date: string) => string;
  format: (value: number) => string;
  isNarrow: boolean;
};

/**
 * The bank transactions bank sync holds back (W2.3 slice 2): what it would
 * leave alone if it ran now, because the change would undo something the
 * user did. Read from the bank's latest data when Review opens and after
 * each sync, and said so; a list that cannot be read says that, never
 * "nothing held" (`HeldReviewProblem`, below the lane's title). Hidden when
 * nothing is held, and for a budget the financial server does not serve.
 */
export function HeldReviewSection({
  held,
  accountName,
  formatDate,
  format,
  isNarrow,
}: HeldReviewSectionProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = held;

  if (state.kind !== 'ready' || state.review.rows.length === 0) return null;

  function opener(row: HeldRow) {
    const { rowId, budget, account } = row;
    if (!rowId || !budget || !account) return null;
    return () => {
      // A phone opens the row itself; the lane beside the table opens the
      // account, as a wide screen did.
      if (isTouch) {
        void navigate(`/transactions/${rowId}`);
        return;
      }
      // The account, narrowed to the row's day and amount: Actual's
      // filters have no condition on one row.
      void navigate(`/accounts/${account}`, {
        state: {
          goBack: true,
          filterConditions: [
            { field: 'date', op: 'is', value: budget.date, type: 'date' },
            { field: 'amount', op: 'is', value: budget.amount, type: 'number' },
          ],
        },
      });
    };
  }

  const heading = (
    <Text style={{ fontSize: 15, fontWeight: 600, color: theme.pageText }}>
      <Trans>Held back by bank sync</Trans>
    </Text>
  );

  const { rows, asOf } = state.review;
  const time = describeCheckedAt(asOf);

  return (
    <View style={{ gap: 8, marginBottom: 18 }}>
      <View style={{ gap: 2, padding: isNarrow ? '12px 0 0' : '4px 0 0' }}>
        {heading}
        <Text
          style={{
            ...styles.tnum,
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          {t('{{count}} transactions', {
            count: rows.length,
            defaultValue_one: '{{count}} transaction',
          })}
        </Text>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {t(
            'What bank sync would leave alone if it ran now, as the bank last reported it, checked at {{time}}.',
            { time },
          )}
        </Text>
      </View>
      <View
        role="list"
        aria-label={t('Held back by bank sync')}
        style={{
          border: `1px solid ${theme.tableBorder}`,
          borderRadius: 6,
          overflow: 'hidden',
          backgroundColor: theme.tableBackground,
        }}
      >
        {rows.map(row => (
          <HeldReviewRow
            key={row.key}
            row={row}
            accountName={accountName}
            formatDate={formatDate}
            format={format}
            isNarrow={isNarrow}
            onShow={opener(row)}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Why what bank sync holds back could not be read, with Try again. It sits
 * below the lane's title, so a problem with the bank's side does not lead.
 */
export function HeldReviewProblem({
  held,
  isNarrow,
}: {
  held: HeldReview;
  isNarrow: boolean;
}) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const { state, reload } = held;
  if (state.kind !== 'problem') return null;

  const heading = (
    <Text style={{ fontSize: 15, fontWeight: 600, color: theme.pageText }}>
      <Trans>Held back by bank sync</Trans>
    </Text>
  );

  return (
    <View style={{ gap: 8, marginBottom: 18, paddingTop: 4 }}>
      {heading}
      <View
        role="alert"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          fontSize: 13,
          color: theme.errorText,
        }}
      >
        <Text>{describeHeldProblem(t, state.error)}</Text>
        <Button
          variant="normal"
          size={isTouch ? 'large' : 'small'}
          onPress={() => void reload()}
        >
          <Trans>Try again</Trans>
        </Button>
      </View>
    </View>
  );
}
