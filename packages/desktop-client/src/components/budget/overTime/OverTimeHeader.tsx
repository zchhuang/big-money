import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  BudgetOverTime,
  BudgetType,
} from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';

import { MonthStepper } from '#components/common/MonthStepper';

import { Amount } from './Amount';
import { AvailableFigure } from './AvailableFigure';
import { CoverButton } from './CoverButton';
import { FillMonthButton } from './FillMonthButton';

type OverTimeHeaderProps = {
  budgetType: BudgetType;
  budget: BudgetOverTime;
  bounds: { start: string; end: string };
  month: string;
  /** The month asked for while it is read. */
  loadingMonth: string | null;
  onSelectMonth: (month: string) => void;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** The month chosen, how it stands, and what to do about it. */
export function OverTimeHeader({
  budgetType,
  budget,
  bounds,
  month,
  loadingMonth,
  onSelectMonth,
  onBudgetAction,
}: OverTimeHeaderProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const now = budget.months.find(entry => entry.month === month);
  const overspent = budget.overspent.at(0);

  return (
    <View
      style={{
        flexDirection: isNarrowWidth ? 'column' : 'row',
        flexWrap: 'wrap',
        alignItems: isNarrowWidth ? 'stretch' : 'flex-end',
        gap: isNarrowWidth ? 10 : '10px 28px',
      }}
    >
      <MonthStepper
        month={month}
        loadingMonth={loadingMonth}
        bounds={bounds}
        today={monthUtils.currentDay()}
        onSelect={onSelectMonth}
      />
      <View
        style={{
          flexDirection: 'row',
          justifyContent: isNarrowWidth ? 'space-between' : undefined,
          gap: 28,
        }}
      >
        <View role="group" aria-label={t('Spent')}>
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            <Trans>Spent</Trans>
          </span>
          <span style={{ whiteSpace: 'nowrap' }}>
            <span style={{ fontSize: 22, fontWeight: 500 }}>
              <Amount value={now?.spent ?? 0} />
            </span>
            <span style={{ ...styles.tnum, color: theme.pageTextSubdued }}>
              {' / '}
              <Amount value={now?.budgeted ?? 0} />
            </span>
          </span>
        </View>
        <AvailableFigure
          budgetType={budgetType}
          value={budget.available}
          isProjected={budget.isProjected}
          month={month}
          onBudgetAction={onBudgetAction}
        />
      </View>
      <View
        style={{
          flexDirection: isNarrowWidth ? 'column-reverse' : 'row',
          marginLeft: isNarrowWidth ? undefined : 'auto',
          gap: 8,
        }}
      >
        <FillMonthButton
          budgetType={budgetType}
          month={month}
          onBudgetAction={onBudgetAction}
        />
        {overspent && (
          <CoverButton
            // Its menu starts from the category it was opened for.
            key={overspent.id}
            category={overspent}
            month={month}
            onBudgetAction={onBudgetAction}
          />
        )}
      </View>
    </View>
  );
}
