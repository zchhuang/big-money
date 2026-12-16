import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { BudgetOverTime } from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';
import { css } from '@emotion/css';

import { Swatch } from '#components/charts/Swatch';
import { WealthPanel } from '#components/wealth/WealthPanel';
import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { SERIES_COLORS } from './seriesColors';

const tableClass = css({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
  '& th, & td': {
    padding: '5px 0 5px 10px',
    textAlign: 'right',
    fontWeight: 400,
    whiteSpace: 'nowrap',
  },
  '& th': { paddingLeft: 0, textAlign: 'left', whiteSpace: 'normal' },
  '& thead th': { fontSize: 11, color: theme.pageTextSubdued },
  '& thead td': { fontSize: 11, color: theme.pageTextSubdued },
  '& tfoot tr > *': { borderTop: `1px solid ${theme.tableBorder}` },
});

type MonthByGroupProps = { budget: BudgetOverTime; month: string };

/** The month chosen, group by group: the key to the chart beside it. */
export function MonthByGroup({ budget, month }: MonthByGroupProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const now = budget.months.find(entry => entry.month === month);
  if (!now) return null;

  const rows = budget.named.map(group => {
    const figures = group.months.find(entry => entry.month === month);
    return {
      id: group.id,
      name: group.name,
      color: SERIES_COLORS[group.colorIndex],
      spent: figures?.spent ?? 0,
      budgeted: figures?.budgeted ?? 0,
    };
  });
  if (budget.hasRest) {
    rows.push({
      id: 'rest',
      name: t('Everything else'),
      color: SERIES_COLORS[SERIES_COLORS.length - 1],
      spent: now.spent - rows.reduce((total, row) => total + row.spent, 0),
      budgeted:
        now.budgeted - rows.reduce((total, row) => total + row.budgeted, 0),
    });
  }

  return (
    <WealthPanel
      title={t('{{month}} by group', {
        month: monthUtils.format(month, 'MMMM', locale),
      })}
    >
      <table className={tableClass}>
        <thead>
          <tr>
            <th scope="col">
              <Trans>Group</Trans>
            </th>
            <td>
              <Trans>Spent</Trans>
            </td>
            <td>
              <Trans>Budgeted</Trans>
            </td>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, name, color, spent, budgeted }) => (
            <tr key={id}>
              <th scope="row">
                <Swatch color={color} />
                &ensp;{name}
              </th>
              <td>
                <Amount value={spent} />
              </td>
              <td style={{ color: theme.pageTextSubdued }}>
                <Amount value={budgeted} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              <Trans>Left of the budget</Trans>
            </th>
            <td colSpan={2} style={{ fontWeight: 600 }}>
              <Amount value={now.budgeted - now.spent} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <Trans>Income received</Trans>
            </th>
            <td colSpan={2}>
              <Amount value={budget.income} />
            </td>
          </tr>
        </tfoot>
      </table>
    </WealthPanel>
  );
}
