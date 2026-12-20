import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  BudgetType,
  OverTimeCategory,
} from '@actual-app/core/shared/budget-over-time';
import type { YearGrid } from '@actual-app/core/shared/budget-year-grid';

import { Amount } from '#components/budget/overTime/Amount';
import { AssignCell } from '#components/budget/overTime/AssignCell';
import { LeftCell } from '#components/budget/overTime/LeftCell';

import { GridFigure } from './GridFigure';
import { isShown } from './gridFilter';
import type { GridFilter } from './gridFilter';
import type { FocusTotals } from './YearGridTable';
import { YearStrip } from './YearStrip';

type YearGridPhoneListProps = {
  budgetType: BudgetType;
  grid: YearGrid;
  month: string;
  focus: ReadonlyMap<string, OverTimeCategory>;
  focusGroups: ReadonlyMap<string, FocusTotals>;
  filter: GridFilter;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** On a phone: a row a category, with its year as a strip under it. */
export function YearGridPhoneList({
  budgetType,
  grid,
  month,
  focus,
  focusGroups,
  filter,
  onBudgetAction,
}: YearGridPhoneListProps) {
  const { t } = useTranslation();
  const dim = { fontSize: 12, color: theme.pageTextSubdued };
  return (
    <View style={{ gap: 10 }}>
      {grid.groups.map(group => {
        const categories = group.categories.filter(entry =>
          isShown(filter, entry),
        );
        if (categories.length === 0) return null;
        const totals = focusGroups.get(group.id);
        return (
          <section
            key={group.id}
            aria-label={group.name}
            style={{
              backgroundColor: theme.tableBackground,
              border: `1px solid ${theme.tableBorder}`,
              borderRadius: 6,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                padding: '10px 12px 6px',
                fontWeight: 600,
              }}
            >
              <span>{group.name}</span>
              {totals && (
                <span>
                  <Amount value={totals.spent} />{' '}
                  <span style={{ ...dim, fontWeight: 400 }}>
                    <Trans>
                      of <Amount value={totals.budgeted} />
                    </Trans>
                  </span>
                </span>
              )}
            </View>
            {categories.map(category => {
              const now = focus.get(category.id);
              return (
                <View
                  key={category.id}
                  style={{
                    padding: '6px 12px 10px',
                    borderTop: `1px solid ${theme.tableBorder}`,
                  }}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <span style={{ overflowWrap: 'anywhere' }}>
                      {category.name}
                    </span>
                    {now && (
                      <LeftCell
                        budgetType={budgetType}
                        category={now}
                        month={month}
                        onBudgetAction={onBudgetAction}
                      />
                    )}
                  </View>
                  <YearStrip months={category.months} />
                  <View
                    style={{
                      ...dim,
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginTop: 2,
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center' }}>
                      {category.stats.usual !== null && (
                        <>
                          <Trans>Usual</Trans>&nbsp;
                          <GridFigure value={category.stats.usual} />
                          &nbsp;·&nbsp;
                        </>
                      )}
                      <Trans>budget</Trans>&nbsp;
                      {now && (
                        <AssignCell
                          name={category.name}
                          value={now.budgeted}
                          onAssign={amount =>
                            onBudgetAction(month, 'budget-amount', {
                              category: category.id,
                              amount,
                            })
                          }
                        />
                      )}
                    </span>
                    {category.stats.usual !== null && (
                      <span
                        style={
                          category.flags.includes('over')
                            ? { color: theme.budgetNumberNegative }
                            : undefined
                        }
                      >
                        {t('over {{count}} of {{total}}', {
                          count: category.stats.overCount,
                          total: category.stats.counted,
                        })}
                      </span>
                    )}
                  </View>
                </View>
              );
            })}
          </section>
        );
      })}
    </View>
  );
}
