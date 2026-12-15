import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioTotals } from '@actual-app/core/types/models';

import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { percentOf } from './holdingRows';
import type { Figures, Sum } from './holdingRows';
import { formatPercent } from './portfolioFigures';
import type { MoneyFormat } from './usePortfolioMoney';

type PortfolioSummaryProps = {
  /** Names the figures, for assistive technology. */
  label: string;
  valueLabel: string;
  totals: Pick<
    PortfolioTotals,
    'total' | 'cash' | 'unrealizedGain' | 'unknownValues' | 'unknownBasis'
  >;
  /** The same positions added up, with their day change and cost. */
  figures: Figures;
  /** The day the day change is for. */
  day: string | null;
  money: MoneyFormat;
  /**
   * For one account: its part of the portfolio, null when that is not known.
   */
  shareOfPortfolio?: number | null;
};

/**
 * The portfolio in four figures. Each says under it what it leaves out, so a
 * partial figure never looks whole.
 */
export function PortfolioSummary({
  label,
  valueLabel,
  totals,
  figures,
  day,
  money,
  shareOfPortfolio,
}: PortfolioSummaryProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();

  const sumOf = (amount: PortfolioTotals['total'], missing: number): Sum => ({
    value: amount && BigInt(amount.minor),
    missing,
  });
  const signed = (percent: number | null, digits?: number) =>
    percent === null ? null : formatPercent(percent, { signed: true, digits });
  const join = (...parts: Array<string | null | false>) =>
    parts.filter(Boolean).join(', ');

  const { waiting } = figures;
  const unknownDay = figures.day.missing - waiting;
  const cells: Array<{
    key: string;
    label: string;
    figure: ReactNode;
    context: string;
  }> = [
    {
      key: 'day',
      label:
        day === null
          ? t('Day change')
          : t('Day change, {{date}}', {
              date: monthUtils.format(day, 'MMM d', locale),
            }),
      figure: <Amount sum={figures.day} money={money} isChange />,
      context:
        figures.day.value === null
          ? t('needs two days of prices in a row')
          : join(
              signed(percentOf(figures.day.value, figures.dayBase), 2),
              waiting > 0 && t('{{count}} not priced yet', { count: waiting }),
              unknownDay > 0 && t('{{count}} unknown', { count: unknownDay }),
            ),
    },
    {
      key: 'gain',
      label: t('Unrealized gain'),
      figure: (
        <Amount
          sum={sumOf(totals.unrealizedGain, totals.unknownBasis)}
          money={money}
          isChange
        />
      ),
      context:
        totals.unrealizedGain === null
          ? t('no cost basis reported')
          : join(
              signed(percentOf(figures.gain.value, figures.cost.value)),
              totals.unknownBasis > 0 &&
                t('{{count}} costs unknown', {
                  count: totals.unknownBasis,
                  defaultValue_one: '{{count}} cost unknown',
                }),
            ),
    },
    {
      key: 'cash',
      label: t('Cash'),
      figure: <Amount sum={sumOf(totals.cash, 0)} money={money} />,
      context: (() => {
        const share = percentOf(
          totals.cash && BigInt(totals.cash.minor),
          totals.total && BigInt(totals.total.minor),
        );
        return share === null
          ? t('cash and sweep')
          : shareOfPortfolio === undefined
            ? t('{{percent}} of the portfolio', {
                percent: formatPercent(share),
              })
            : t('{{percent}} of the account', {
                percent: formatPercent(share),
              });
      })(),
    },
  ];
  if (shareOfPortfolio !== undefined && shareOfPortfolio !== null) {
    cells.push({
      key: 'share',
      label: t('Share of portfolio'),
      figure: (
        <span style={styles.tnum}>{formatPercent(shareOfPortfolio)}</span>
      ),
      context: t('of every account'),
    });
  }

  return (
    <View
      role="group"
      aria-label={label}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        gap: isNarrowWidth ? '12px 24px' : 32,
      }}
    >
      <View
        role="group"
        aria-label={valueLabel}
        style={{ flexBasis: isNarrowWidth ? '100%' : undefined }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: 12,
            fontWeight: 400,
            color: theme.pageTextSubdued,
          }}
        >
          {valueLabel}
        </h2>
        <Amount
          sum={sumOf(totals.total, totals.unknownValues)}
          money={money}
          style={{
            fontSize: 30,
            fontWeight: 600,
            letterSpacing: '-0.03em',
            lineHeight: 1.15,
          }}
        />
        {totals.unknownValues > 0 && (
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {totals.total === null
              ? t('no holding has a price')
              : t('partial · {{count}} holdings unpriced', {
                  count: totals.unknownValues,
                  defaultValue_one: 'partial · {{count}} holding unpriced',
                })}
          </span>
        )}
      </View>
      {cells.map(cell => (
        <View
          key={cell.key}
          role="group"
          aria-label={cell.label}
          style={{ gap: 1 }}
        >
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {cell.label}
          </span>
          <span style={{ fontSize: 18, fontWeight: 500 }}>{cell.figure}</span>
          <span
            style={{
              ...styles.tnum,
              fontSize: 12,
              color: theme.pageTextSubdued,
            }}
          >
            {cell.context}
          </span>
        </View>
      ))}
    </View>
  );
}
