import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type { GridMonth } from '@actual-app/core/shared/budget-year-grid';
import * as monthUtils from '@actual-app/core/shared/months';

import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';

import { overTint } from './gridColors';
import { GridFigure } from './GridFigure';

/**
 * What a category spent in a month before the one chosen. Over its budget it
 * is tinted and topped with a line; under half of it, dim.
 */
export function HistoryCell({
  name,
  entry: { month, spent, budgeted },
}: {
  name: string;
  entry: GridMonth;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const locale = useLocale();
  const isOver = spent > 0 && spent > budgeted;
  const isLow = budgeted > 0 && spent < budgeted / 2;
  return (
    <td
      title={t('{{name}}, {{month}}: spent {{spent}} of {{budgeted}}', {
        name,
        month: monthUtils.format(month, 'MMMM yyyy', locale),
        spent: withMinus(format(spent, 'financial')),
        budgeted: withMinus(format(budgeted, 'financial')),
      })}
      style={{
        color: isOver
          ? theme.budgetNumberNegative
          : isLow
            ? theme.pageTextSubdued
            : undefined,
        backgroundColor: isOver ? overTint : undefined,
        boxShadow: isOver
          ? `inset 0 2px 0 ${theme.budgetNumberNegative}`
          : undefined,
      }}
    >
      {isOver && (
        <span style={styles.visuallyHidden}>
          <Trans>Over budget:</Trans>{' '}
        </span>
      )}
      <GridFigure value={spent} />
    </td>
  );
}
