import { Fragment } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type {
  BudgetType,
  OverTimeCategory,
} from '@actual-app/core/shared/budget-over-time';
import type { YearGrid } from '@actual-app/core/shared/budget-year-grid';
import * as monthUtils from '@actual-app/core/shared/months';
import { css } from '@emotion/css';

import { Amount } from '#components/budget/overTime/Amount';
import { useLocale } from '#hooks/useLocale';

import { FocusCells } from './FocusCells';
import { focusTint } from './gridColors';
import { GridFigure } from './GridFigure';
import { isShown } from './gridFilter';
import type { GridFilter } from './gridFilter';
import { HistoryCell } from './HistoryCell';
import { StatsCells } from './StatsCells';

const tableClass = css({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
  ...styles.tnum,
  '& th, & td': {
    height: 30,
    padding: '0 8px',
    textAlign: 'right',
    whiteSpace: 'nowrap',
    borderTop: `1px solid ${theme.tableBorder}`,
  },
  '& thead th': {
    height: 30,
    border: 0,
    fontSize: 12,
    fontWeight: 400,
    color: theme.pageTextSubdued,
  },
  '& [scope=row]': {
    textAlign: 'left',
    fontWeight: 400,
    paddingLeft: 14,
    maxWidth: 200,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  '& tr[data-group] > *': {
    height: 34,
    fontWeight: 600,
    borderTop: `1px solid ${theme.pageTextSubdued}`,
  },
  '& tr[data-group] > [scope=row]': { paddingLeft: 10, fontWeight: 600 },
  '& tbody tr:hover > *': { backgroundColor: theme.tableRowBackgroundHover },
});

export type FocusTotals = { spent: number; budgeted: number; left: number };

type YearGridTableProps = {
  budgetType: BudgetType;
  grid: YearGrid;
  month: string;
  /** The month chosen, by category and by group. */
  focus: ReadonlyMap<string, OverTimeCategory>;
  focusGroups: ReadonlyMap<string, FocusTotals>;
  filter: GridFilter;
  onSelectMonth: (month: string) => void;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  onShowActivity: (categoryId: string) => void;
};

/**
 * Every category as a row and every month before the one chosen as a figure;
 * the month chosen to change on the right, then how the year went.
 */
export function YearGridTable({
  budgetType,
  grid,
  month,
  focus,
  focusGroups,
  filter,
  onSelectMonth,
  onBudgetAction,
  onShowActivity,
}: YearGridTableProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const groups = grid.groups
    .map(group => ({
      ...group,
      categories: group.categories.filter(entry => isShown(filter, entry)),
    }))
    .filter(group => filter === 'all' || group.categories.length > 0);
  const focusHead = { backgroundColor: focusTint, color: theme.pageText };

  return (
    <table className={tableClass} aria-label={t('Spending by category')}>
      <thead>
        <tr>
          <th scope="col" style={{ textAlign: 'left', paddingLeft: 14 }}>
            <Trans>Spent by month</Trans>
          </th>
          {grid.months.map(entry => (
            <th key={entry} scope="col">
              <Button
                variant="bare"
                aria-label={t('Open {{month}}', {
                  month: monthUtils.format(entry, 'MMMM yyyy', locale),
                })}
                onPress={() => onSelectMonth(entry)}
                style={{
                  marginLeft: 'auto',
                  padding: '2px 4px',
                  fontSize: 'inherit',
                  color: 'inherit',
                }}
              >
                {monthUtils.format(
                  entry,
                  entry.endsWith('-01') || entry === grid.months[0]
                    ? 'MMM yyyy'
                    : 'MMM',
                  locale,
                )}
              </Button>
            </th>
          ))}
          <th
            scope="col"
            style={{
              ...focusHead,
              borderLeft: `1px solid ${theme.pageTextSubdued}`,
            }}
          >
            <Trans>Budgeted</Trans>
          </th>
          <th scope="col" style={focusHead}>
            <Trans>Spent</Trans>
          </th>
          <th scope="col" style={focusHead}>
            <Trans>Left</Trans>
          </th>
          <th
            scope="col"
            style={{ borderLeft: `1px solid ${theme.tableBorder}` }}
          >
            <Trans>Usual</Trans>
          </th>
          <th scope="col">
            <Trans>Over budget</Trans>
          </th>
          <th scope="col">
            <Trans>Last 3 months</Trans>
          </th>
        </tr>
      </thead>
      <tbody>
        {groups.map(group => {
          const totals = focusGroups.get(group.id);
          return (
            <Fragment key={group.id}>
              <tr data-group>
                <th scope="row">{group.name}</th>
                {group.months.map(entry => (
                  <td key={entry.month}>
                    <GridFigure value={entry.spent} />
                  </td>
                ))}
                <td
                  style={{
                    backgroundColor: focusTint,
                    borderLeft: `1px solid ${theme.pageTextSubdued}`,
                  }}
                >
                  {totals && <Amount value={totals.budgeted} />}
                </td>
                <td style={{ backgroundColor: focusTint }}>
                  {totals && <Amount value={totals.spent} />}
                </td>
                <td
                  style={{
                    backgroundColor: focusTint,
                    color:
                      totals && totals.left < 0
                        ? theme.budgetNumberNegative
                        : undefined,
                  }}
                >
                  {totals && <Amount value={totals.left} />}
                </td>
                <td
                  colSpan={3}
                  style={{ borderLeft: `1px solid ${theme.tableBorder}` }}
                />
              </tr>
              {group.categories.map(category => {
                const now = focus.get(category.id);
                return (
                  <tr key={category.id}>
                    <th scope="row">{category.name}</th>
                    {category.months.map(entry => (
                      <HistoryCell
                        key={entry.month}
                        name={category.name}
                        entry={entry}
                      />
                    ))}
                    {now ? (
                      <FocusCells
                        budgetType={budgetType}
                        category={now}
                        month={month}
                        onBudgetAction={onBudgetAction}
                        onShowActivity={onShowActivity}
                      />
                    ) : (
                      <td
                        colSpan={3}
                        style={{
                          backgroundColor: focusTint,
                          borderLeft: `1px solid ${theme.pageTextSubdued}`,
                        }}
                      />
                    )}
                    <StatsCells category={category} />
                  </tr>
                );
              })}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
