import { Trans, useTranslation } from 'react-i18next';

import * as monthUtils from '@actual-app/core/shared/months';
import type { CategorySuggestion } from '@actual-app/core/shared/suggested-budget/models';
import { MONTHS_TO_COMPARE } from '@actual-app/core/shared/suggested-budget/oneOffs';
import {
  getMonthlyShare,
  getSteadiness,
} from '@actual-app/core/shared/suggested-budget/suggestBudget';

import { useLocale } from '#hooks/useLocale';

import { WholeAmount } from './WholeAmount';

type CategoryLeadProps = { category: CategorySuggestion };

/** What a usual month is for a category, and how steady it is. */
export function CategoryLead({ category }: CategoryLeadProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { usual, months, bills } = category;

  const billsText = bills.map(bill => (
    <span key={bill.key}>
      <Trans>
        {{ name: bill.name ?? t('A bill') }} is{' '}
        <WholeAmount value={bill.amount} /> every {{ months: bill.everyMonths }}{' '}
        months. Spread out, that is{' '}
        <WholeAmount value={getMonthlyShare(bill)} /> a month.
      </Trans>{' '}
    </span>
  ));

  if (months.length < MONTHS_TO_COMPARE) {
    return (
      <>
        {billsText}
        {months.map(({ month, spent }) => (
          <span key={month}>
            <Trans>
              {{ month: monthUtils.format(month, 'MMMM', locale) }} came to{' '}
              <WholeAmount value={spent} />.
            </Trans>{' '}
          </span>
        ))}
        <Trans>
          What is usual, and what is out of line, shows from three full months.
        </Trans>
      </>
    );
  }
  if (usual == null || usual.average <= 0) {
    return bills.length > 0 ? (
      billsText
    ) : (
      <Trans>In a usual month you spend nothing here.</Trans>
    );
  }
  const { average, low, high } = usual;
  const steadiness = getSteadiness(category);
  return (
    <>
      {billsText}
      {high === low ? (
        <Trans>
          A usual month is <WholeAmount value={average} />, the same every time.
        </Trans>
      ) : steadiness === 'steady' ? (
        <Trans>
          A usual month is <WholeAmount value={average} />. It is steady,
          between <WholeAmount value={low} /> and <WholeAmount value={high} />.
        </Trans>
      ) : steadiness === 'varies' ? (
        <Trans>
          A usual month is <WholeAmount value={average} />. It varies, between{' '}
          <WholeAmount value={low} /> and <WholeAmount value={high} />.
        </Trans>
      ) : (
        <Trans>
          It comes and goes, from <WholeAmount value={low} /> to{' '}
          <WholeAmount value={high} />, and averages{' '}
          <WholeAmount value={average} /> a month.
        </Trans>
      )}
    </>
  );
}
