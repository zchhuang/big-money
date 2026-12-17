import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { Tooltip } from '@actual-app/components/tooltip';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { SuggestedBudget } from '@actual-app/core/shared/suggested-budget/models';

import { MonthDetails } from '#components/budget/overTime/MonthDetails';
import { useLocale } from '#hooks/useLocale';
import { useWideLayout } from '#hooks/useWideLayout';

import { WholeAmount } from './WholeAmount';

const SERIES = theme.chartSeries1;
// Not collected from its first day, so never drawn as a whole month.
const HATCHED = `repeating-linear-gradient(135deg, ${SERIES} 0 2px, transparent 2px 7px)`;

type HistoryChartProps = {
  months: SuggestedBudget['months'];
  planned: number;
  month: string;
};

/** The months the budget rests on, against what it comes to. */
export function HistoryChart({ months, planned, month }: HistoryChartProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const locale = useLocale();
  const height = isNarrowWidth ? 130 : isWide ? 220 : 160;
  const most = Math.max(1, planned, ...months.map(({ spent }) => spent)) * 1.04;
  const size = (value: number) => (Math.max(0, value) / most) * height;
  const hasLeftOut = months.some(({ leftOut }) => leftOut > 0);
  const captionHeight = 20;

  return (
    <View role="group" aria-label={t('Spending by month')} style={{ gap: 10 }}>
      <View style={{ position: 'relative', flexDirection: 'row', gap: 6 }}>
        {months.map(({ month: entry, kind, spent, leftOut }) => {
          const title = monthUtils.format(entry, 'MMMM yyyy', locale);
          return (
            <View key={entry} style={{ flex: 1, minWidth: 0 }}>
              <Tooltip
                placement="top"
                offset={4}
                content={
                  <MonthDetails
                    title={title}
                    rows={[
                      ...(leftOut > 0
                        ? [
                            {
                              key: 'usual',
                              label: t('Usual spending'),
                              value: spent - leftOut,
                            },
                            {
                              key: 'out',
                              label: t('Unusual, or spread out'),
                              value: leftOut,
                            },
                          ]
                        : []),
                      { key: 'spent', label: t('Spent'), value: spent },
                    ]}
                  />
                }
              >
                <View style={{ width: '100%', textAlign: 'center' }}>
                  <span
                    style={{
                      ...styles.tnum,
                      height: captionHeight,
                      fontSize: isNarrowWidth ? 11 : 12,
                      whiteSpace: 'nowrap',
                      color:
                        kind === 'full'
                          ? theme.pageText
                          : theme.pageTextSubdued,
                    }}
                  >
                    <WholeAmount value={spent} />
                  </span>
                  <View
                    style={{
                      height,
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
                          width: '60%',
                          maxWidth: isWide ? 120 : 72,
                          height: Math.max(3, size(leftOut) - 2),
                          border: `1.5px solid ${SERIES}`,
                        }}
                      />
                    )}
                    <div
                      style={{
                        boxSizing: 'border-box',
                        flexShrink: 0,
                        width: '60%',
                        maxWidth: isWide ? 120 : 72,
                        height: size(spent - Math.max(0, leftOut)),
                        ...(kind === 'full'
                          ? { backgroundColor: SERIES }
                          : kind === 'partial'
                            ? {
                                backgroundImage: HATCHED,
                                border: `1px solid ${SERIES}`,
                                borderBottom: 0,
                              }
                            : {
                                border: `1.5px dashed ${theme.pageTextSubdued}`,
                                borderBottom: 0,
                              }),
                      }}
                    />
                  </View>
                  <span
                    style={{
                      marginTop: 4,
                      fontSize: 12,
                      color: theme.pageTextSubdued,
                    }}
                  >
                    {monthUtils.format(entry, 'MMM', locale)}
                    {kind !== 'full' && (
                      <>
                        <br />
                        {kind === 'partial' ? t('part only') : t('so far')}
                      </>
                    )}
                  </span>
                </View>
              </Tooltip>
            </View>
          );
        })}
        {planned > 0 && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: captionHeight + height - size(planned),
              borderTop: `1.5px dashed ${theme.pageText}`,
              pointerEvents: 'none',
            }}
          />
        )}
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: '3px 16px',
          fontSize: 12,
          color: theme.pageTextSubdued,
        }}
      >
        {hasLeftOut && (
          <span>
            <span
              style={{
                display: 'inline-block',
                width: 10,
                height: 10,
                marginRight: 6,
                border: `1.5px solid ${SERIES}`,
              }}
            />
            <Trans>Left out: unusual purchases, and bills spread out</Trans>
          </span>
        )}
        {planned > 0 && (
          <span>
            <span
              style={{
                display: 'inline-block',
                width: 14,
                marginRight: 6,
                verticalAlign: 'middle',
                borderTop: `2px dashed ${theme.pageText}`,
              }}
            />
            {t('Budget for {{month}}', {
              month: monthUtils.format(month, 'MMMM', locale),
            })}{' '}
            <WholeAmount value={planned} />
          </span>
        )}
      </View>
    </View>
  );
}
