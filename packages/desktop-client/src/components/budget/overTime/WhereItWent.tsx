import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { buildMonthShares } from '@actual-app/core/shared/budget-month-shares';
import type {
  BudgetOverTime,
  BudgetType,
} from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';

import { OutsideMonthRow } from '#components/budget/one-offs/OutsideMonthRow';
import {
  useOutsideMonth,
  useOutsideMonthPrefs,
} from '#components/budget/one-offs/useOutsideMonth';
import { useWideLayout } from '#hooks/useWideLayout';

import { Amount } from './Amount';
import { SHARE_COLUMNS } from './shareColumns';
import { ShareGroupRow } from './ShareGroupRow';
import { ShareKey } from './ShareKey';
import type { MonthBills } from './useMonthBills';

type WhereItWentProps = {
  budgetType: BudgetType;
  budget: BudgetOverTime;
  month: string;
  bills: MonthBills;
  onSelectMonth: (month: string) => void;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  onShowActivity: (categoryId: string) => void;
};

/** Each group's part of the month, the most spent first. */
export function WhereItWent({
  budgetType,
  budget,
  month,
  bills,
  ...actions
}: WhereItWentProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const prefs = useOutsideMonthPrefs();
  const read = useOutsideMonth(
    monthUtils.firstDayOfMonth(month),
    monthUtils.lastDayOfMonth(month),
  );
  const { groups, hidden, outside, total, unplacedDue } = buildMonthShares(
    budget,
    month,
    bills.kind === 'ready'
      ? bills.bills.map(({ category, occurrences }) => ({
          categoryId: category?.id ?? null,
          amount: occurrences[0].amount,
        }))
      : [],
    // Until the sorted payments are read, the groups are left out already.
    read.kind === 'ready'
      ? read.outside
      : { groups: prefs.groups, payments: [] },
  );
  const scale = Math.max(
    0,
    ...groups.map(({ spent, due, budgeted }) =>
      Math.max(spent + due, budgeted),
    ),
  );
  const openCount = isNarrowWidth ? 0 : isWide ? 2 : 1;
  const row = {
    display: 'grid',
    gridTemplateColumns: isNarrowWidth
      ? 'minmax(0, 1fr) auto'
      : SHARE_COLUMNS.desktop,
    columnGap: 10,
    padding: '8px 0',
    borderTop: `1px solid ${theme.tableBorder}`,
    textAlign: 'right',
  } as const;
  const figures = ({ spent, budgeted }: typeof total) =>
    isNarrowWidth ? (
      <span>
        <Amount value={spent} />
        <span style={{ color: theme.pageTextSubdued }}>
          {' / '}
          <Amount value={budgeted} />
        </span>
      </span>
    ) : (
      <>
        <span style={{ gridColumn: 4 }}>
          <Amount value={spent} />
        </span>
        <span style={{ color: theme.pageTextSubdued }}>
          <Amount value={budgeted} />
        </span>
      </>
    );

  return (
    <View
      role="region"
      aria-label={t('Where it went')}
      style={{
        minWidth: 0,
        gap: 10,
        padding: isNarrowWidth ? 12 : '14px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          gap: '4px 16px',
        }}
      >
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
          <Trans>Where it went</Trans>
        </h2>
        <ShareKey />
      </View>
      <View>
        {!isNarrowWidth && (
          <div
            aria-hidden
            style={{
              ...row,
              padding: '0 0 4px',
              borderTop: 0,
              fontSize: 11,
              color: theme.pageTextSubdued,
            }}
          >
            <span style={{ gridColumn: 4 }}>
              <Trans>Spent</Trans>
            </span>
            <span>
              <Trans>Budgeted</Trans>
            </span>
            <span>
              <Trans>Left</Trans>
            </span>
          </div>
        )}
        {groups.map((group, index) => (
          <ShareGroupRow
            key={group.id}
            budgetType={budgetType}
            group={group}
            month={month}
            scale={scale}
            isOpenAtFirst={index < openCount || group.overspentCount > 0}
            {...actions}
          />
        ))}
        {hidden && (
          <div style={{ ...row, color: theme.pageTextSubdued }}>
            <span style={{ textAlign: 'left' }}>
              <Trans>Hidden groups</Trans>
            </span>
            {figures(hidden)}
          </div>
        )}
        {outside && (
          <OutsideMonthRow
            month={month}
            style={{ ...row, color: theme.pageTextSubdued }}
          >
            {figures(outside)}
          </OutsideMonthRow>
        )}
        <div style={{ ...row, fontWeight: 600 }}>
          <span style={{ textAlign: 'left' }}>
            <Trans>Total</Trans>
          </span>
          {figures(total)}
        </div>
      </View>
      <View style={{ gap: 4, fontSize: 12, color: theme.pageTextSubdued }}>
        {unplacedDue !== 0 && (
          <span>
            <Trans>
              <Amount value={unplacedDue} /> still due has no category yet, so
              it is in no group.
            </Trans>
          </span>
        )}
        <span>
          <Trans>
            Income received: <Amount value={budget.income} />
          </Trans>
        </span>
      </View>
    </View>
  );
}
