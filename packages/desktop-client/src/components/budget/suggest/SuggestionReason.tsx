import { Trans, useTranslation } from 'react-i18next';

import * as monthUtils from '@actual-app/core/shared/months';
import type { CategorySuggestion } from '@actual-app/core/shared/suggested-budget/models';
import { MONTHS_TO_COMPARE } from '@actual-app/core/shared/suggested-budget/oneOffs';

import { useLocale } from '#hooks/useLocale';

import { WholeAmount } from './WholeAmount';

/** Why a category gets the amount it does, in one line. */
export function SuggestionReason({
  category: { basis, usual, months, oneOffs, bills, scheduled },
}: {
  category: CategorySuggestion;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const average = usual?.average ?? 0;
  const left = oneOffs.filter(({ isCounted }) => !isCounted);
  const leftTotal = left.reduce((total, { amount }) => total + amount, 0);

  if (basis === 'scheduled') {
    const [first] = scheduled;
    const total = scheduled.reduce((sum, { amount }) => sum + amount, 0);
    return scheduled.length === 1 ? (
      <Trans>
        {{ name: first.name ?? t('A scheduled payment') }},{' '}
        <WholeAmount value={total} />, is due{' '}
        {{ date: monthUtils.format(first.date, 'MMMM d', locale) }}
      </Trans>
    ) : (
      <Trans>
        {{ payments: scheduled.length }} scheduled payments come to{' '}
        <WholeAmount value={total} />
      </Trans>
    );
  }
  if (basis === 'bill') {
    const [bill] = bills;
    return bills.length === 1 ? (
      <Trans>
        {{ name: bill.name ?? t('A bill') }},{' '}
        <WholeAmount value={bill.amount} /> every {{ months: bill.everyMonths }}{' '}
        months, spread out
      </Trans>
    ) : (
      <Trans>
        {{ bills: bills.length }} bills that come less often, spread out
      </Trans>
    );
  }
  if (basis === 'nothing') {
    return leftTotal > 0 ? (
      <Trans>
        Nothing usual, besides <WholeAmount value={leftTotal} /> of unusual
        purchases
      </Trans>
    ) : months.length < MONTHS_TO_COMPARE ? (
      <Trans>Nothing spent so far</Trans>
    ) : (
      <Trans>Nothing spent in a usual month</Trans>
    );
  }
  if (months.length < MONTHS_TO_COMPARE) {
    return months.length === 1 ? (
      <Trans>
        {{ month: monthUtils.format(months[0].month, 'MMMM', locale) }} came to{' '}
        <WholeAmount value={months[0].spent} />
      </Trans>
    ) : (
      <Trans>
        <WholeAmount value={average} /> a month over two months
      </Trans>
    );
  }
  return (
    <>
      {basis === 'steady' && leftTotal > 0 ? (
        <Trans>
          The same every month, besides <WholeAmount value={leftTotal} /> of
          unusual purchases
        </Trans>
      ) : basis === 'steady' ? (
        <Trans>The same every month</Trans>
      ) : leftTotal > 0 ? (
        <Trans>
          Usually <WholeAmount value={average} />, without{' '}
          <WholeAmount value={leftTotal} /> of unusual purchases
        </Trans>
      ) : (
        <Trans>
          Usually <WholeAmount value={average} />, between{' '}
          <WholeAmount value={usual?.low ?? 0} /> and{' '}
          <WholeAmount value={usual?.high ?? 0} />
        </Trans>
      )}
      {bills.length > 0 && (
        <>
          {'. '}
          <Trans>Includes a bill that comes less often</Trans>
        </>
      )}
    </>
  );
}
