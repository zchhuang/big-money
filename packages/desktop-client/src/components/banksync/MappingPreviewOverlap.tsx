import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  HeldReason,
  Overlap,
  OverlapRow,
} from '@actual-app/core/server/financial-sync/history-preview';
import type { TFunction } from 'i18next';

import { FinancialText } from '#components/FinancialText';
import { Checkbox } from '#components/forms';
import { signedAmount } from '#components/review/reviewQueueModel';

import { outcomeOf } from './mappingPreviewModel';

type MappingPreviewOverlapProps = {
  overlap: Overlap;
  /** The budget row to keep, null to add the bank's as new, undefined: undecided. */
  decision: string | null | undefined;
  isDisabled: boolean;
  format: (value: number) => string;
  onDecide: (rowId: string | null) => void;
};

function heldText(t: TFunction, reason: HeldReason) {
  switch (reason) {
    case 'actual-bank-sync':
      return t("this account uses Actual's bank sync");
    case 'reconciled':
      return t('yours is reconciled');
    case 'transfer':
      return t('yours is part of a transfer');
    case 'split':
      return t('yours is split');
    default:
      return reason satisfies never;
  }
}

/**
 * One bank transaction the budget account may already have, and what the
 * import does with it: keep the person's row, ask them which, merge, or
 * add the bank's beside it.
 */
export function MappingPreviewOverlap({
  overlap,
  decision,
  isDisabled,
  format,
  onDecide,
}: MappingPreviewOverlapProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { transaction, kind } = overlap;
  const target = isNarrowWidth ? 40 : undefined;
  const dim = { fontSize: 12, color: theme.pageTextSubdued };

  function describe(row: OverlapRow) {
    return (
      <>
        <Text style={{ ...styles.tnum, ...dim, whiteSpace: 'nowrap' }}>
          {row.date}
        </Text>{' '}
        <Text style={{ color: theme.pageText }}>
          {row.payee ?? t('No payee')}
        </Text>{' '}
        <FinancialText style={{ ...styles.tnum, color: theme.pageText }}>
          {signedAmount(row.amount, format)}
        </FinancialText>
      </>
    );
  }

  const outcome = outcomeOf(overlap);
  const outcomeText = {
    merge: t('Will merge into your transaction'),
    'merge-split': t('Will merge into your split'),
    'left-out': t(
      "Left out: Actual's import skips a transaction that matches a reconciled one",
    ),
    beside: t("The bank's transaction is added beside yours"),
  }[outcome];

  return (
    <View
      role="listitem"
      aria-label={`${transaction.date} ${transaction.imported_payee}`}
      style={{
        gap: 4,
        padding: '8px 0',
        borderTop: `1px solid ${theme.tableBorder}`,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          gap: 8,
          alignItems: 'baseline',
          flexWrap: 'wrap',
        }}
      >
        <Text style={{ ...styles.tnum, ...dim }}>{transaction.date}</Text>
        <Text style={{ flex: 1, minWidth: 120, color: theme.pageText }}>
          {transaction.imported_payee}
        </Text>
        <FinancialText
          style={{
            ...styles.tnum,
            fontWeight: 500,
            color:
              transaction.amount < 0
                ? theme.numberNegative
                : theme.numberPositive,
          }}
        >
          {signedAmount(transaction.amount, format)}
        </FinancialText>
        {kind === 'choose' && decision === undefined && (
          <Text style={{ fontSize: 12, color: theme.brand }}>
            {t('? choose')}
          </Text>
        )}
      </View>

      {kind === 'adopt' && (
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 4,
            minHeight: target,
            fontSize: 13,
          }}
        >
          <Checkbox
            checked={decision !== null}
            disabled={isDisabled}
            onChange={event =>
              onDecide(event.currentTarget.checked ? overlap.rows[0].id : null)
            }
          />
          <Text style={{ color: theme.pageTextSubdued }}>
            <Trans>Keep yours:</Trans>
          </Text>{' '}
          {describe(overlap.rows[0])}
        </label>
      )}

      {kind === 'choose' && (
        <View role="radiogroup" aria-label={t('Which is the same transaction')}>
          {overlap.rows.map(row => (
            <label
              key={row.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
                minHeight: target,
                fontSize: 13,
              }}
            >
              <input
                type="radio"
                name={`keep-${transaction.imported_id}`}
                checked={decision === row.id}
                disabled={isDisabled}
                onChange={() => onDecide(row.id)}
                style={{ accentColor: theme.brand }}
              />
              <Text style={{ color: theme.pageTextSubdued }}>
                <Trans>Keep yours:</Trans>
              </Text>{' '}
              {describe(row)}
            </label>
          ))}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minHeight: target,
              fontSize: 13,
              color: theme.pageTextSubdued,
            }}
          >
            <input
              type="radio"
              name={`keep-${transaction.imported_id}`}
              checked={decision === null}
              disabled={isDisabled}
              onChange={() => onDecide(null)}
              style={{ accentColor: theme.brand }}
            />
            {t("None of these: add the bank's transaction")}
          </label>
        </View>
      )}

      {(kind === 'merges' || kind === 'held') && (
        <View style={{ gap: 2 }}>
          <Text style={{ fontSize: 13, color: theme.pageTextSubdued }}>
            {kind === 'held' && overlap.reasons?.length
              ? t('Not kept ({{reasons}}). {{outcome}}.', {
                  reasons: overlap.reasons
                    .map(reason => heldText(t, reason))
                    .join(', '),
                  outcome: outcomeText,
                })
              : `${outcomeText}.`}
          </Text>
          {overlap.rows.map(row => (
            <Text key={row.id} style={{ fontSize: 13 }}>
              {describe(row)}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}
