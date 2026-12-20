import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { GridMonth } from '@actual-app/core/shared/budget-year-grid';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

/**
 * A bar a month against the budget, a dashed line. A month over it is
 * Outflow. The figures are beside it, so assistive technology hears only how
 * many months were over.
 */
export function YearBars({
  months,
  budget,
}: {
  months: readonly GridMonth[];
  budget: number;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const top = Math.max(budget * 1.4, ...months.map(entry => entry.spent), 1);
  const over = months.filter(
    entry => entry.spent > 0 && entry.spent > entry.budgeted,
  ).length;
  return (
    <div
      role="img"
      aria-label={t('Over budget in {{count}} of the last {{total}} months', {
        count: over,
        total: months.length,
      })}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'flex-end',
        gap: 2,
        height: 28,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      {months.map(({ month, spent, budgeted }) => (
        <span
          key={month}
          title={monthUtils.format(month, 'MMMM yyyy', locale)}
          style={{
            flex: 1,
            height: `${Math.max(0, spent / top) * 100}%`,
            minHeight: spent > 0 ? 1 : 0,
            borderRadius: '1px 1px 0 0',
            backgroundColor:
              spent > 0 && spent > budgeted
                ? theme.budgetNumberNegative
                : theme.pageTextSubdued,
          }}
        />
      ))}
      {budget > 0 && (
        <span
          aria-hidden
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: `${(budget / top) * 100}%`,
            borderTop: `1.5px dashed ${theme.pageText}`,
            opacity: 0.8,
          }}
        />
      )}
    </div>
  );
}
