import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type { GridCategory } from '@actual-app/core/shared/budget-year-grid';

import { GridFigure } from './GridFigure';

/** How a category's year went: a usual month, months over, and its trend. */
export function StatsCells({
  category: { stats, flags },
}: {
  category: GridCategory;
}) {
  const { t } = useTranslation();
  const dim = { color: theme.pageTextSubdued };
  if (stats.usual === null) {
    return (
      <td
        colSpan={3}
        style={{ ...dim, borderLeft: `1px solid ${theme.tableBorder}` }}
      >
        <Trans>Too new to judge</Trans>
      </td>
    );
  }
  const trend = stats.trend;
  return (
    <>
      <td style={{ borderLeft: `1px solid ${theme.tableBorder}` }}>
        <GridFigure value={stats.usual} />
      </td>
      <td
        style={
          flags.includes('over') ? { color: theme.budgetNumberNegative } : dim
        }
      >
        {t('{{count}} of {{total}}', {
          count: stats.overCount,
          total: stats.counted,
        })}
      </td>
      <td style={flags.includes('rising') ? undefined : dim}>
        {trend === null ? (
          '–'
        ) : (
          <>
            {trend !== 0 && <span aria-hidden>{trend > 0 ? '▲ ' : '▼ '}</span>}
            <span style={styles.visuallyHidden}>
              {trend > 0 ? t('Up') : trend < 0 ? t('Down') : ''}{' '}
            </span>
            {Math.abs(trend)}%
          </>
        )}
      </td>
    </>
  );
}
