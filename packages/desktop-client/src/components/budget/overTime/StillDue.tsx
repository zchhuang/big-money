import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { MonthLine } from '@actual-app/core/shared/budget-month-line';

import { Link } from '#components/common/Link';
import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import {
  getAmountColor,
  getStateColor,
} from '#components/schedules/scheduleColors';
import { useScheduleText } from '#components/schedules/useScheduleText';
import { WealthPanel } from '#components/wealth/WealthPanel';

import { Amount } from './Amount';
import type { MonthBill } from './useMonthBills';

type StillDueProps = { line: MonthLine; due: MonthBill[]; today: string };

/** The bills the month still has to pay, in date order. */
export function StillDue({ line, due, today }: StillDueProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const text = useScheduleText(today);
  const shown = due.slice(0, isNarrowWidth ? 4 : 7);
  const moreCount = due.length - shown.length;

  return (
    <WealthPanel
      title={t('Still due')}
      action={
        due.length > 0 && (
          <span style={{ fontWeight: 600 }}>
            <Amount value={line.due.amount} />
          </span>
        )
      }
    >
      {due.length === 0 ? (
        <span style={{ color: theme.pageTextSubdued }}>
          <Trans>No more scheduled payments this month.</Trans>
        </span>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {shown.map(row => {
            const { date, amount, isAbout } = row.occurrences[0];
            return (
              <li
                key={row.key}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) auto',
                  alignItems: 'baseline',
                  columnGap: 12,
                  padding: '7px 0',
                  borderTop: `1px solid ${theme.tableBorder}`,
                }}
              >
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {text.name(row)}
                </span>
                <PrivacyFilter>
                  <FinancialText
                    style={{
                      color: getAmountColor({ amount, flow: row.flow }),
                    }}
                  >
                    {text.amount(amount, isAbout)}
                  </FinancialText>
                </PrivacyFilter>
                <span
                  style={{
                    gridColumn: '1 / -1',
                    fontSize: 12,
                    color: theme.pageTextSubdued,
                  }}
                >
                  {row.category?.name ?? t('no category yet')}
                  {' · '}
                  {text.shortDay(date)}
                  {' · '}
                  <span style={{ color: getStateColor(row) }}>
                    {text.when(date)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <View style={{ alignItems: 'flex-start', fontSize: 12 }}>
        <Link variant="internal" to="/schedules">
          {moreCount > 0
            ? t('{{count}} more in Schedules', { count: moreCount })
            : t('Open Schedules')}
        </Link>
      </View>
    </WealthPanel>
  );
}
