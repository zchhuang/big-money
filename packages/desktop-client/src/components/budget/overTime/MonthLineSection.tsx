import { MonthLineRead } from './MonthLineRead';
import { useLineRange } from './useMonthLine';
import type { MonthLineInput } from './useMonthLine';

/** Is this month fine? A sentence, the month as a line, and what is to come. */
export function MonthLineSection(props: Omit<MonthLineInput, 'range'>) {
  const range = useLineRange(props.budget, props.today);
  return (
    <MonthLineRead
      // Other days are read anew, so one month never shows another's line.
      key={`${range.start}/${range.end}`}
      {...props}
      range={range}
    />
  );
}
