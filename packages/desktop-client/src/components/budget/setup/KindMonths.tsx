import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { WholeAmount } from '#components/budget/suggest/WholeAmount';
import { useLocale } from '#hooks/useLocale';

import { KIND_ORDER, kindStyle } from './kindStyles';
import type { LookBackMonth } from './setupModel';
import { ShortAmount } from './ShortAmount';

type KindMonthsProps = {
  months: readonly LookBackMonth[];
  height?: number;
};

/**
 * One column a month, stacked by kind, the figure above it. Months outside the
 * usual window are dimmed, a partial one is hollow and marked.
 */
export function KindMonths({ months, height }: KindMonthsProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const plot = height ?? (isNarrowWidth ? 120 : 170);
  const most = Math.max(1, ...months.map(({ total }) => total));
  const size = (value: number) => (value / most) * (plot - 4);

  return (
    <View
      role="list"
      aria-label={t('Spending by month')}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: isNarrowWidth ? 2 : 6,
      }}
    >
      {months.map(entry => {
        const name = monthUtils.format(entry.month, 'MMM', locale);
        return (
          <View
            key={entry.month}
            role="listitem"
            aria-label={t('{{month}}: {{state}}', {
              month: monthUtils.format(entry.month, 'MMMM yyyy', locale),
              state: entry.isPartial
                ? t('partial, not counted')
                : entry.isUsualMonth
                  ? t('in the usual month')
                  : t('read for yearly costs'),
            })}
            style={{
              flex: 1,
              minWidth: 0,
              alignItems: 'center',
              fontSize: isNarrowWidth ? 10 : 12,
              color: theme.pageTextSubdued,
              opacity: entry.isUsualMonth ? 1 : 0.55,
              ...(isNarrowWidth ? {} : { fontVariantNumeric: 'tabular-nums' }),
            }}
          >
            <span
              style={{
                minHeight: 17,
                whiteSpace: 'nowrap',
                fontWeight: 500,
                color: entry.isUsualMonth
                  ? theme.pageText
                  : theme.pageTextSubdued,
              }}
            >
              {isNarrowWidth && entry.total >= 100000 ? (
                // Twelve columns on a phone leave room for 1.2k, not 1,240.
                <ShortAmount value={entry.total} />
              ) : (
                <WholeAmount value={entry.total} />
              )}
            </span>
            <View
              style={{
                alignSelf: 'stretch',
                height: plot,
                margin: '4px 0',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: 2,
                borderBottom: `1px solid ${theme.pageTextSubdued}`,
              }}
            >
              {entry.isPartial ? (
                <div
                  style={{
                    boxSizing: 'border-box',
                    width: 'min(64%, 46px)',
                    height: Math.max(2, size(entry.total)),
                    border: `1px dashed ${theme.pageTextSubdued}`,
                  }}
                />
              ) : (
                [...KIND_ORDER]
                  .reverse()
                  .filter(kind => entry.byKind[kind] > 0)
                  .map(kind => (
                    <div
                      key={kind}
                      style={{
                        flexShrink: 0,
                        width: 'min(64%, 46px)',
                        height: Math.max(2, size(entry.byKind[kind])),
                        ...kindStyle(kind),
                      }}
                    />
                  ))
              )}
            </View>
            <span>
              {isNarrowWidth ? name.slice(0, 1) : name}
              {entry.isPartial && !isNarrowWidth && '*'}
            </span>
          </View>
        );
      })}
    </View>
  );
}
