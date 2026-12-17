import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { SuggestedBudget } from '@actual-app/core/shared/suggested-budget/models';
import { MONTHS_TO_COMPARE } from '@actual-app/core/shared/suggested-budget/oneOffs';

import { useLocale } from '#hooks/useLocale';

import { WholeAmount } from './WholeAmount';

type SuggestionVerdictProps = {
  suggestion: SuggestedBudget;
  planned: number;
};

/** What a usual month comes to, or why that cannot be said yet. */
export function SuggestionVerdict({
  suggestion: { coverage, usualMonth, usualIncome, groups },
  planned,
}: SuggestionVerdictProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const count = coverage.full.length;
  const name = (month: string) => monthUtils.format(month, 'MMMM', locale);
  const oneOffs = groups
    .flatMap(({ categories }) => categories)
    .flatMap(entry => entry.oneOffs)
    .filter(({ isCounted }) => !isCounted).length;

  let title;
  let basis;
  if (count === 0) {
    title = t('No full month to go by yet');
    basis = coverage.firstFull
      ? t(
          'Scheduled payments can be budgeted now. {{month}} will be the first full month, so more can be suggested after it.',
          { month: name(coverage.firstFull) },
        )
      : t('There are no transactions to work a budget out from yet.');
  } else if (count < MONTHS_TO_COMPARE) {
    title =
      count === 1
        ? t('One full month to go by: {{month}}', {
            month: name(coverage.full[0]),
          })
        : t('Two full months to go by');
    basis = t(
      'That is too little to show what is usual, so only scheduled payments are ticked. The rest is what was spent, for you to judge.',
    );
  } else {
    title = (
      <Trans>
        A usual month costs you about <WholeAmount value={usualMonth ?? 0} />
      </Trans>
    );
    const span = {
      count,
      first: name(coverage.full[0]),
      last: name(coverage.full[count - 1]),
    };
    basis =
      oneOffs === 0
        ? t(
            'From your last {{count}} full months, {{first}} to {{last}}.',
            span,
          )
        : oneOffs === 1
          ? t(
              'From your last {{count}} full months, {{first}} to {{last}}, leaving out one unusual purchase.',
              span,
            )
          : t(
              'From your last {{count}} full months, {{first}} to {{last}}, leaving out {{oneOffs}} unusual purchases.',
              { ...span, oneOffs },
            );
  }
  const left = (usualIncome ?? 0) - planned;

  return (
    <View style={{ gap: 5, maxWidth: 760 }}>
      <h2
        style={{
          margin: 0,
          fontSize: isNarrowWidth ? 25 : 30,
          fontWeight: 600,
          letterSpacing: '-0.03em',
          lineHeight: 1.15,
          textWrap: 'balance',
        }}
      >
        {title}
      </h2>
      <p
        style={{
          margin: 0,
          fontSize: 15,
          lineHeight: 1.45,
          color: theme.pageTextSubdued,
        }}
      >
        {basis}{' '}
        {usualIncome != null &&
          planned > 0 &&
          (count < MONTHS_TO_COMPARE ? (
            <Trans>
              This budget comes to <WholeAmount value={planned} />. About{' '}
              <WholeAmount value={usualIncome} /> a month came in.
            </Trans>
          ) : left >= 0 ? (
            <Trans>
              This budget comes to <WholeAmount value={planned} />. You usually
              take in <WholeAmount value={usualIncome} />, which leaves{' '}
              <WholeAmount value={left} />.
            </Trans>
          ) : (
            <Trans>
              This budget comes to <WholeAmount value={planned} />, which is{' '}
              <WholeAmount value={-left} /> more than the{' '}
              <WholeAmount value={usualIncome} /> you usually take in.
            </Trans>
          ))}
      </p>
    </View>
  );
}
