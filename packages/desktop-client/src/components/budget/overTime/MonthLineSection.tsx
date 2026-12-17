import type {
  BudgetOverTime,
  BudgetType,
} from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';

import { useExpectedPayments } from '#components/schedules/useExpectedPayments';

import { MonthLineRead } from './MonthLineRead';
import { useLineRange } from './useMonthLine';

type MonthLineSectionProps = {
  budgetType: BudgetType;
  budget: BudgetOverTime;
  month: string;
};

/** Is this month fine? A sentence, the month as a line, and what is to come. */
export function MonthLineSection(props: MonthLineSectionProps) {
  const today = monthUtils.currentDay();
  const payments = useExpectedPayments(today);
  const range = useLineRange(props.budget, today);
  return (
    <MonthLineRead
      // Other days are read anew, so one month never shows another's line.
      key={`${range.start}/${range.end}`}
      {...props}
      today={today}
      payments={payments}
      range={range}
    />
  );
}
