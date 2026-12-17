import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { CategorySuggestion } from '@actual-app/core/shared/suggested-budget/models';

import { useLocale } from '#hooks/useLocale';

import { WholeAmount } from './WholeAmount';

const SERIES = theme.chartSeries1;
const HEIGHT = 104;
const CAPTION = 20;

type CategoryChartProps = Pick<CategorySuggestion, 'months' | 'usual'>;

/** One category's full months, over the range they usually fall in. */
export function CategoryChart({ months, usual }: CategoryChartProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const most = Math.max(1, ...months.map(({ spent }) => spent)) * 1.04;
  const size = (value: number) => (Math.max(0, value) / most) * HEIGHT;
  const hasRange = usual != null && usual.high > usual.low && months.length > 1;

  return (
    <View
      role="group"
      aria-label={t('Spending by month')}
      style={{ gap: 6, fontSize: 12 }}
    >
      <View style={{ position: 'relative', flexDirection: 'row', gap: 4 }}>
        {hasRange && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: CAPTION + HEIGHT - size(usual.high),
              height: Math.max(2, size(usual.high) - size(usual.low)),
              backgroundColor: theme.tableBorder,
            }}
          />
        )}
        {months.map(({ month, spent, leftOut }) => (
          <View
            key={month}
            // Above the band, which is drawn first.
            style={{ position: 'relative', flex: 1, textAlign: 'center' }}
          >
            <span style={{ height: CAPTION, whiteSpace: 'nowrap' }}>
              <WholeAmount value={spent} />
            </span>
            <View
              style={{
                height: HEIGHT,
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: 2,
                borderBottom: `1px solid ${theme.pageTextSubdued}`,
              }}
            >
              {leftOut > 0 && (
                <div
                  style={{
                    boxSizing: 'border-box',
                    flexShrink: 0,
                    width: '56%',
                    height: Math.max(3, size(leftOut) - 2),
                    border: `1.5px solid ${SERIES}`,
                  }}
                />
              )}
              <div
                style={{
                  flexShrink: 0,
                  width: '56%',
                  height: size(spent - Math.max(0, leftOut)),
                  backgroundColor: SERIES,
                }}
              />
            </View>
            <span style={{ marginTop: 4, color: theme.pageTextSubdued }}>
              {monthUtils.format(month, 'MMM', locale)}
            </span>
          </View>
        ))}
      </View>
      {hasRange && (
        <span style={{ color: theme.pageTextSubdued }}>
          <span
            style={{
              display: 'inline-block',
              width: 14,
              height: 9,
              marginRight: 6,
              backgroundColor: theme.tableBorder,
            }}
          />
          <Trans>Usual range</Trans>
        </span>
      )}
    </View>
  );
}
