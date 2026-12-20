import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { GridMonth } from '@actual-app/core/shared/budget-year-grid';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

/**
 * A category's months as a row of squares: the more of its budget spent, the
 * brighter; over it, Outflow. The figures are in the grid, so assistive
 * technology hears only how many months were over.
 */
export function YearStrip({ months }: { months: readonly GridMonth[] }) {
  const { t } = useTranslation();
  const locale = useLocale();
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
        display: 'grid',
        gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))`,
        gap: 2,
        marginTop: 6,
      }}
    >
      {months.map(({ month, spent, budgeted }) => {
        const isOver = spent > 0 && spent > budgeted;
        const share = budgeted > 0 ? Math.max(0, spent / budgeted) : 0;
        return (
          <span
            key={month}
            title={monthUtils.format(month, 'MMMM yyyy', locale)}
            style={{
              height: 14,
              borderRadius: 2,
              backgroundColor: isOver
                ? theme.budgetNumberNegative
                : `color-mix(in srgb, ${theme.pageText} ${Math.round(8 + share * 40)}%, ${theme.tableBackground})`,
            }}
          />
        );
      })}
    </div>
  );
}
