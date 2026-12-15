import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import {
  SvgCheveronDown,
  SvgCheveronRight,
} from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { Swatch } from '#components/charts/Swatch';
import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { CategoryTable } from './CategoryTable';
import { MonthColumns } from './MonthColumns';
import { MonthDetails } from './MonthDetails';
import type { BudgetType, OverTimeGroup } from './overTimeModel';
import { SERIES_COLORS } from './seriesColors';
import { useMonthTitle } from './useMonthTitle';

type GroupPanelProps = {
  budgetType: BudgetType;
  group: OverTimeGroup;
  month: string;
  current: string;
  /** Phones show a group closed until it is pressed or needs attention. */
  needsAttention: boolean;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  onShowActivity: (categoryId: string) => void;
};

/** One group over time, on its own scale, with its categories below. */
export function GroupPanel({
  budgetType,
  group,
  month,
  current,
  needsAttention,
  onBudgetAction,
  onShowActivity,
}: GroupPanelProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const describe = useMonthTitle();
  const [isOpened, setIsOpened] = useState<boolean | null>(null);
  // Once opened it stays, or covering a category would close it.
  if (needsAttention && isOpened === null) setIsOpened(true);
  const isOpen = !isNarrowWidth || isOpened === true;

  const color = SERIES_COLORS[group.colorIndex];
  const now = group.months.find(entry => entry.month === month);
  const Chevron = isOpen ? SvgCheveronDown : SvgCheveronRight;
  const figures = now && (
    <span style={{ ...styles.tnum, fontSize: 13, whiteSpace: 'nowrap' }}>
      <Amount value={now.spent} />
      <span style={{ color: theme.pageTextSubdued }}>
        {' / '}
        <Amount value={now.budgeted} />
      </span>
    </span>
  );
  const title = (
    <View
      style={{
        flex: 1,
        minWidth: 0,
        flexDirection: isOpen ? 'row' : 'column',
        alignItems: isOpen ? 'center' : 'stretch',
        justifyContent: 'space-between',
        gap: isOpen ? 8 : 2,
        textAlign: 'left',
      }}
    >
      <View
        style={{
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <Swatch color={color} />
        <span
          style={{
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 15,
            fontWeight: 600,
          }}
        >
          {group.name}
        </span>
        {isNarrowWidth && !isOpen && <Chevron width={14} height={14} />}
      </View>
      {figures}
    </View>
  );

  return (
    <View
      role="region"
      aria-label={group.name}
      style={{
        minWidth: 0,
        gap: 12,
        padding: isNarrowWidth ? 12 : '14px 16px',
        gridColumn: isNarrowWidth && isOpen ? '1 / -1' : undefined,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      {isNarrowWidth ? (
        <Button
          variant="bare"
          aria-expanded={isOpen}
          onPress={() => setIsOpened(!isOpen)}
          style={{ minHeight: 44, padding: 0, gap: 8 }}
        >
          {title}
          {isOpen && <Chevron width={14} height={14} />}
        </Button>
      ) : (
        title
      )}
      <MonthColumns
        label={t('{{name}}, month by month', { name: group.name })}
        height={isOpen ? 110 : 44}
        selected={month}
        months={group.months.map(entry => ({
          ...entry,
          isSoFar: entry.month === current,
          tick: monthUtils.format(entry.month, 'MMMMM', locale),
          title: describe(entry),
          segments: [{ key: group.id, color, value: entry.spent }],
          details: (
            <MonthDetails
              title={monthUtils.format(entry.month, 'MMMM yyyy', locale)}
              rows={[
                {
                  key: 'spent',
                  label: t('Spent'),
                  value: entry.spent,
                  color,
                },
                {
                  key: 'budgeted',
                  label: t('Budgeted'),
                  value: entry.budgeted,
                },
              ]}
            />
          ),
        }))}
      />
      {isOpen && (
        <CategoryTable
          budgetType={budgetType}
          group={group}
          month={month}
          onBudgetAction={onBudgetAction}
          onShowActivity={onShowActivity}
        />
      )}
    </View>
  );
}
