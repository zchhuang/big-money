import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';
import { useQuery } from '@tanstack/react-query';

import { Link } from '#components/common/Link';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { useSyncedPref } from '#hooks/useSyncedPref';

import { wealthQueries } from './queries';
import { WealthPanel } from './WealthPanel';

const SHOWN = 3;

/** This month's spending against its budget, and what ran over. */
export function BudgetPanel() {
  const { t } = useTranslation();
  const format = useFormat();
  const locale = useLocale();
  const [budgetType = 'envelope'] = useSyncedPref('budgetType');
  const { data } = useQuery(
    wealthQueries.budget(budgetType === 'tracking' ? 'tracking' : 'envelope'),
  );
  if (!data) return null;
  const { month, spent, budgeted, over } = data;
  const monthName = monthUtils.format(month, 'MMMM', locale);
  // On the first of a month every budget is still 0: nothing is within it, and
  // whatever was spent is not over it.
  const hasBudget = budgeted > 0;
  const names = over.slice(0, SHOWN).join(', ');
  const more = over.length - SHOWN;
  return (
    <WealthPanel
      title={t('{{month}} budget', { month: monthName })}
      action={
        <Link variant="internal" to="/budget">
          <Trans>Budget</Trans>
        </Link>
      }
    >
      <span style={styles.tnum}>
        <PrivacyFilter>
          <span style={{ fontSize: 18 }}>{format(spent, 'financial')}</span>{' '}
          <span style={{ color: theme.pageTextSubdued }}>
            {hasBudget
              ? t('of {{amount}}', { amount: format(budgeted, 'financial') })
              : t('spent')}
          </span>
        </PrivacyFilter>
      </span>
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {!hasBudget
          ? t('No budget for {{month}} yet.', { month: monthName })
          : over.length === 0
            ? t('Every category is within its balance.')
            : more > 0
              ? t('Overspent: {{names}} and {{count}} more', {
                  names,
                  count: more,
                })
              : t('Overspent: {{names}}', { names })}
      </span>
    </WealthPanel>
  );
}
