import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioTotals } from '@actual-app/core/types/models';

import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { percentOf } from './holdingRows';
import type { Figures, Sum } from './holdingRows';
import { formatPercent } from './portfolioFigures';
import { SummaryFigures } from './SummaryFigures';
import type { SummaryCell } from './SummaryFigures';
import type { MoneyFormat } from './usePortfolioMoney';

type PortfolioSummaryProps = {
  /** Names the figures, for assistive technology. */
  label: string;
  valueLabel: string;
  totals: Pick<
    PortfolioTotals,
    'total' | 'cash' | 'unrealizedGain' | 'unknownValues' | 'unknownBasis'
  >;
  /** Accounts with no holdings read yet: the value leaves them out. */
  unread: number;
  /** The same positions added up, with their day change and cost. */
  figures: Figures;
  /** The day the day change is for. */
  day: string | null;
  money: MoneyFormat;
  /**
   * For one account: its part of the portfolio, null when that is not known.
   */
  shareOfPortfolio?: number | null;
  /** That share leaves out something with no value, here or elsewhere. */
  isSharePartial?: boolean;
};

/**
 * The portfolio in four figures. Each says under it what it leaves out, so a
 * partial figure never looks whole.
 */
export function PortfolioSummary({
  label,
  valueLabel,
  totals,
  unread,
  figures,
  day,
  money,
  shareOfPortfolio,
  isSharePartial = false,
}: PortfolioSummaryProps) {
  const { t } = useTranslation();
  const locale = useLocale();

  const sumOf = (amount: PortfolioTotals['total'], missing: number): Sum => ({
    value: amount && BigInt(amount.minor),
    missing,
  });
  const signed = (percent: number | null, digits?: number) =>
    percent === null ? null : formatPercent(percent, { signed: true, digits });
  const join = (...parts: Array<string | null | false>) =>
    parts.filter(Boolean).join(', ');

  const { waiting, later } = figures;
  const unknownDay = figures.day.missing - waiting - later.count;
  // Only cash: a day change and a gain do not apply, so none is missing.
  const hasNoDay = figures.day.value === null && figures.day.missing === 0;
  const hasNoGain = totals.unrealizedGain === null && totals.unknownBasis === 0;
  const cells: SummaryCell[] = [
    {
      key: 'day',
      label:
        day === null
          ? t('Day change')
          : t('Day change, {{date}}', {
              date: monthUtils.format(day, 'MMM d', locale),
            }),
      figure: <Amount sum={figures.day} money={money} isChange />,
      context: hasNoDay
        ? ''
        : figures.day.value === null
          ? figures.splitSuspects === figures.day.missing
            ? t('price moved by about the size of a split')
            : t('waiting for prices and activity')
          : join(
              signed(percentOf(figures.day.value, figures.dayBase), 2),
              waiting > 0 && t('{{count}} not priced yet', { count: waiting }),
              later.count > 0 &&
                t('{{count}} priced later', { count: later.count }),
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
      context: hasNoGain
        ? ''
        : totals.unrealizedGain === null
          ? figures.cost.value === null
            ? t('no cost basis reported')
            : t('needs prices and costs')
          : join(
              signed(percentOf(figures.gain.value, figures.gainBase)),
              totals.unknownBasis > 0 &&
                // Only a cost that is missing is called one: a holding with no
                // price, or a short one, has no gain either.
                (figures.cost.missing - figures.costShorts >=
                figures.gain.missing
                  ? t('{{count}} costs unknown', {
                      count: totals.unknownBasis,
                      defaultValue_one: '{{count}} cost unknown',
                    })
                  : t('{{count}} unknown', { count: totals.unknownBasis })),
              figures.costFrom.derived > 0 &&
                t('{{count}} costs from your trades', {
                  count: figures.costFrom.derived,
                  defaultValue_one: '{{count}} cost from your trades',
                }),
            ),
    },
    {
      key: 'cash',
      label: t('Cash'),
      figure: (
        <Amount
          sum={sumOf(totals.cash, totals.cash === null ? 1 : 0)}
          money={money}
        />
      ),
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
        <span style={styles.tnum}>
          {formatPercent(shareOfPortfolio)}
          {isSharePartial && (
            <span role="img" aria-label={t('partial')}>
              *
            </span>
          )}
        </span>
      ),
      context: isSharePartial
        ? t('of what has a value')
        : t('of every account'),
    });
  }

  const partial = [
    totals.unknownValues > 0 &&
      (totals.total === null
        ? t('no holding has a price')
        : t('partial · {{count}} holdings unpriced', {
            count: totals.unknownValues,
            defaultValue_one: 'partial · {{count}} holding unpriced',
          })),
    unread > 0 &&
      (totals.total === null || totals.unknownValues > 0
        ? t('{{count}} accounts not read yet', {
            count: unread,
            defaultValue_one: '{{count}} account not read yet',
          })
        : t('partial · {{count}} accounts not read yet', {
            count: unread,
            defaultValue_one: 'partial · {{count}} account not read yet',
          })),
    figures.splitSuspects > 0 &&
      t('uncertain · {{count}} prices moved by about the size of a split', {
        count: figures.splitSuspects,
        defaultValue_one:
          'uncertain · {{count}} price moved by about the size of a split',
      }),
  ].filter(part => typeof part === 'string');

  return (
    <SummaryFigures
      label={label}
      valueLabel={valueLabel}
      value={sumOf(
        totals.total,
        totals.unknownValues + unread + figures.splitSuspects,
      )}
      valueNote={partial.length > 0 ? partial.join(' · ') : null}
      money={money}
      cells={cells}
    />
  );
}
