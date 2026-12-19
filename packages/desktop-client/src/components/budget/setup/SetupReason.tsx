import { Trans, useTranslation } from 'react-i18next';

import { MONTHS_TO_COMPARE } from '@actual-app/core/shared/suggested-budget/oneOffs';

import { SuggestionReason } from '#components/budget/suggest/SuggestionReason';
import { WholeAmount } from '#components/budget/suggest/WholeAmount';

import type { SetupCategory } from './analysis';

/**
 * Why a category gets its amount, in one line: what it was averaged from,
 * what was left out of it by name, and what a yearly cost adds.
 */
export function SetupReason({ category }: { category: SetupCategory }) {
  const { t } = useTranslation();
  const { base, leftOut, yearly } = category;
  const count = base.months.length;
  const payee = (name: string | null) => name || t('No payee');

  const spread = yearly.map(({ item, perMonth }, index) => (
    <span key={item.transactionId}>
      {index > 0 && '; '}
      <Trans>
        <WholeAmount value={item.amount} /> a year to{' '}
        {{ payee: payee(item.payeeName) }}, <WholeAmount value={perMonth} /> a
        month
      </Trans>
    </span>
  ));
  if (base.basis === 'nothing' && yearly.length > 0) return spread;

  const isAverage = count >= MONTHS_TO_COMPARE && base.basis === 'usual';
  const isSteady = count >= MONTHS_TO_COMPARE && base.basis === 'steady';
  return (
    <>
      {isAverage ? (
        <Trans count={count}>Average of {{ count }} months, plus 10%</Trans>
      ) : isSteady ? (
        <Trans>The same every month</Trans>
      ) : (
        <SuggestionReason category={base} />
      )}
      {(isAverage || isSteady) &&
        leftOut.map(payment => (
          <span key={payment.id}>
            <Trans>
              , without the <WholeAmount value={payment.amount} /> to{' '}
              {{ payee: payee(payment.payeeName) }}
            </Trans>
          </span>
        ))}
      {yearly.length > 0 && (
        <>
          {'; '}
          <Trans>with a yearly cost:</Trans> {spread}
        </>
      )}
    </>
  );
}
