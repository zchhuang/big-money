import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import {
  SvgCheveronLeft,
  SvgCheveronRight,
} from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { AvailableFigure } from './AvailableFigure';
import { CoverButton } from './CoverButton';
import { FillMonthButton } from './FillMonthButton';
import type { BudgetOverTime, BudgetType } from './overTimeModel';

type OverTimeHeaderProps = {
  budgetType: BudgetType;
  budget: BudgetOverTime;
  bounds: { start: string; end: string };
  month: string;
  onSelectMonth: (month: string) => void;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** The month chosen, how it stands, and what to do about it. */
export function OverTimeHeader({
  budgetType,
  budget,
  bounds,
  month,
  onSelectMonth,
  onBudgetAction,
}: OverTimeHeaderProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const current = monthUtils.currentMonth();
  const today = monthUtils.currentDay();
  const now = budget.months.find(entry => entry.month === month);
  const overspent = budget.overspent.at(0);

  const step = (
    label: string,
    target: string,
    isDisabled: boolean,
    Icon: typeof SvgCheveronLeft,
  ) => (
    <Button
      aria-label={label}
      isDisabled={isDisabled}
      onPress={() => onSelectMonth(target)}
      style={{
        width: isNarrowWidth ? styles.mobileMinHeight : 28,
        height: isNarrowWidth ? styles.mobileMinHeight : 28,
        padding: 0,
      }}
    >
      <Icon width={14} height={14} />
    </Button>
  );

  return (
    <View
      style={{
        flexDirection: isNarrowWidth ? 'column' : 'row',
        flexWrap: 'wrap',
        alignItems: isNarrowWidth ? 'stretch' : 'flex-end',
        gap: isNarrowWidth ? 10 : '10px 28px',
      }}
    >
      <View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: isNarrowWidth ? 'space-between' : undefined,
            gap: 10,
          }}
        >
          {step(
            t('Previous month'),
            monthUtils.subMonths(month, 1),
            month <= bounds.start,
            SvgCheveronLeft,
          )}
          <h2
            data-testid="over-time-month"
            style={{
              margin: 0,
              minWidth: isNarrowWidth ? undefined : 150,
              textAlign: 'center',
              fontSize: 20,
              fontWeight: 600,
            }}
          >
            {monthUtils.format(month, 'MMMM yyyy', locale)}
          </h2>
          {step(
            t('Next month'),
            monthUtils.addMonths(month, 1),
            month >= bounds.end,
            SvgCheveronRight,
          )}
        </View>
        <View
          style={{
            minHeight: 18,
            marginTop: 4,
            alignItems: isNarrowWidth ? 'center' : 'flex-start',
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          {month === current ? (
            t('day {{day}} of {{count}}', {
              day: Number(today.slice(8)),
              count: Number(monthUtils.lastDayOfMonth(month).slice(8)),
            })
          ) : (
            <Button
              variant="bare"
              onPress={() => onSelectMonth(current)}
              style={{ padding: 0, fontSize: 12, textDecoration: 'underline' }}
            >
              <Trans>Back to this month</Trans>
            </Button>
          )}
        </View>
      </View>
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
