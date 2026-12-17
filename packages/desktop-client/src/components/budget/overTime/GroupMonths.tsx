import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { ShareGroup } from '@actual-app/core/shared/budget-month-shares';
import * as monthUtils from '@actual-app/core/shared/months';

import { PrivacyFilter } from '#components/PrivacyFilter';
import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';

import { layOutColumns } from './layOutColumns';
import { MonthColumns } from './MonthColumns';
import { MonthDetails } from './MonthDetails';
import { SERIES_COLORS } from './seriesColors';
import { useMonthTitle } from './useMonthTitle';

const HEIGHT = 64;

type GroupMonthsProps = {
  group: ShareGroup;
  month: string;
  onSelectMonth: (month: string) => void;
};

/** One group month by month, on a scale of its own. */
export function GroupMonths({ group, month, onSelectMonth }: GroupMonthsProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const format = useFormat();
  const describe = useMonthTitle();
  const color = SERIES_COLORS[group.colorIndex];
  const current = monthUtils.currentMonth();
  const months = group.months.map(entry => ({
    ...entry,
    segments: [{ key: group.id, color, value: entry.spent }],
  }));
  const { low, high } = layOutColumns(months, HEIGHT);
  const whole = (value: number) =>
    withMinus(format(value, 'financial-no-decimals'));

  return (
    <View style={{ gap: 4, paddingLeft: isNarrowWidth ? 0 : 18 }}>
      <span
        style={{ ...styles.tnum, fontSize: 11, color: theme.pageTextSubdued }}
      >
        <PrivacyFilter>
          {t('Scale: {{low}} to {{high}}', {
            low: whole(low),
            high: whole(high),
          })}
        </PrivacyFilter>
      </span>
      <MonthColumns
        onSelect={onSelectMonth}
        label={t('{{name}}, month by month', { name: group.name })}
        height={HEIGHT}
        selected={month}
        months={months.map(entry => ({
          ...entry,
          isSoFar: entry.month === current,
          tick: monthUtils.format(entry.month, 'MMMMM', locale),
          title: describe(entry),
          details: (
            <MonthDetails
              title={monthUtils.format(entry.month, 'MMMM yyyy', locale)}
              rows={[
                { key: 'spent', label: t('Spent'), value: entry.spent, color },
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
    </View>
  );
}
