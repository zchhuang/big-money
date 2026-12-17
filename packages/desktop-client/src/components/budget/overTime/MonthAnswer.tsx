import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { MonthLine } from '@actual-app/core/shared/budget-month-line';

import { Amount } from './Amount';
import { MonthVerdict } from './MonthVerdict';

type MonthAnswerProps = { line: MonthLine; isWithoutBills: boolean };

/** How the month stands, in a sentence, and what it rests on. */
export function MonthAnswer({ line, isWithoutBills }: MonthAnswerProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { due } = line;
  return (
    <View style={{ gap: 4 }}>
      <h2
        data-testid="month-answer"
        style={{
          margin: 0,
          fontSize: isNarrowWidth ? 24 : 30,
          fontWeight: 600,
          lineHeight: 1.15,
          letterSpacing: '-0.03em',
          textWrap: 'balance',
          color:
            line.status === 'over' ? theme.budgetNumberNegative : undefined,
        }}
      >
        <MonthVerdict line={line} />
      </h2>
      {/* Not a paragraph: hidden amounts are blocks, which one cannot hold. */}
      <div style={{ fontSize: 14, color: theme.pageTextSubdued }}>
        {getReasons(line).map((reason, index) => (
          <span key={index}>{reason} </span>
        ))}
        {due.unknownCount > 0 &&
          t('{{count}} bills have no amount, so they are not counted.', {
            count: due.unknownCount,
            defaultValue_one:
              '{{count}} bill has no amount, so it is not counted.',
          })}
        {isWithoutBills && (
          <Trans>
            Scheduled payments could not be read, so no bills are counted.
          </Trans>
        )}
      </div>
    </View>
  );
}

/** Sentences that each stand on their own. */
function getReasons({
  status,
  when,
  spent,
  budgeted,
  left,
  due,
  perDay,
  daysLeft,
  usual,
  usualPerDay,
}: MonthLine): ReactNode[] {
  const usualMonth = usual != null && (
    <Trans key="usual">
      A usual month comes to <Amount value={usual} />.
    </Trans>
  );
  if (when === 'past') {
    return [
      <Trans key="spent">
        <Amount value={spent} /> was spent.
      </Trans>,
      usualMonth,
    ];
  }
  if (status === 'noBudget') {
    return [
      spent !== 0 && (
        <Trans key="spent">
          <Amount value={spent} /> is spent so far.
        </Trans>
      ),
      due.count > 0 && (
        <Trans key="due">
          <Amount value={due.amount} /> is still due.
        </Trans>
      ),
      usualMonth,
    ];
  }
  if (status === 'over') {
    return [
      spent > budgeted ? (
        <Trans key="over">
          Spending is already <Amount value={spent - budgeted} /> over the
          budget.
        </Trans>
      ) : (
        <Trans key="rest">
          Only <Amount value={budgeted - spent} /> of the budget is left.
        </Trans>
      ),
      due.count > 0 && (
        <Trans key="due">
          <Amount value={due.amount} /> is still due.
        </Trans>
      ),
    ];
  }
  const usualDay = usualPerDay != null && (
    <Trans key="usual">
      From here on you usually spend <Amount value={usualPerDay} /> a day,
      besides bills.
    </Trans>
  );
  return [
    daysLeft === 1 ? (
      <Trans key="days">
        <Amount value={left} /> is for the last day.
      </Trans>
    ) : status === 'tight' ? (
      <Trans key="days" count={daysLeft}>
        <Amount value={left} /> has to last {{ count: daysLeft }} days.
      </Trans>
    ) : (
      perDay != null && (
        <Trans key="days" count={daysLeft}>
          That is <Amount value={perDay} /> a day for {{ count: daysLeft }}{' '}
          days.
        </Trans>
      )
    ),
    usualDay,
  ];
}
