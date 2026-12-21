import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { basisGapSentence } from './basisText';
import { CostAmount } from './CostAmount';
import { dayUnknownSentence } from './dayChangeText';
import { percentOf, shownDay, totalOf } from './holdingRows';
import type { HoldingRow } from './holdingRows';
import { formatPercent, formatPrice, formatQuantity } from './portfolioFigures';
import { Private } from './Private';
import { SummaryFigures } from './SummaryFigures';
import type { SummaryCell } from './SummaryFigures';
import type { MoneyFormat } from './usePortfolioMoney';

type HoldingSummaryProps = {
  label: string;
  /** One; two when it is held both long and short. */
  rows: readonly HoldingRow[];
  day: string | null;
  /** Null when the portfolio's value is not known. */
  share: number | null;
  /** The portfolio's value leaves out something with no value. */
  isSharePartial: boolean;
  currencyCode: string;
  money: MoneyFormat;
};

/** One holding in seven figures, at every account together. */
export function HoldingSummary({
  label,
  rows,
  day,
  share,
  isSharePartial,
  currencyCode,
  money,
}: HoldingSummaryProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const figures = totalOf(rows);
  const only = rows.length === 1 ? rows[0] : null;
  const shown = shownDay(figures);
  const accounts = new Set(rows.flatMap(({ accountIds }) => accountIds)).size;

  const shortDay = (date: string) => monthUtils.format(date, 'MMM d', locale);
  const longDay = (date: string) =>
    monthUtils.format(date, 'MMM d, yyyy', locale);
  const month = (date: string) => monthUtils.format(date, 'MMMM yyyy', locale);
  const join = (...parts: Array<string | null | false>) =>
    parts.filter(Boolean).join(', ');
  const signed = (percent: number | null, digits?: number) =>
    percent === null ? null : formatPercent(percent, { signed: true, digits });
  const plain = (figure: ReactNode, missing = t('unknown')) => (
    <span
      style={{
        ...styles.tnum,
        color: figure === null ? theme.pageTextSubdued : undefined,
      }}
    >
      {figure ?? missing}
    </span>
  );

  const quantities = rows
    .flatMap(({ quantity, isShort }) =>
      quantity === null
        ? []
        : isShort
          ? t('{{quantity}} short', { quantity: formatQuantity(quantity) })
          : formatQuantity(quantity),
    )
    .join(', ');

  const cells: SummaryCell[] = [
    {
      key: 'day',
      label:
        shown.since !== null
          ? t('Change since {{date}}', { date: shortDay(shown.since) })
          : day === null
            ? t('Day change')
            : t('Day change, {{date}}', { date: shortDay(day) }),
      figure: <Amount sum={shown.sum} money={money} isChange />,
      context:
        shown.sum.value === null
          ? figures.splitSuspects === figures.day.missing
            ? t('price moved by about the size of a split')
            : figures.waiting > 0 &&
                figures.waiting === figures.day.missing &&
                only?.pricedOn
              ? t('no price since {{date}}', {
                  date: shortDay(only.pricedOn),
                })
              : dayUnknownSentence(t, only?.dayGap ?? null, shortDay)
          : join(
              signed(percentOf(shown.sum.value, shown.base), 2),
              shown.sum.missing > 0 &&
                t('{{count}} unknown', { count: shown.sum.missing }),
            ),
    },
    {
      key: 'price',
      label: t('Price'),
      figure: plain(
        only?.price ? formatPrice(only.price, currencyCode) : null,
        only && !only.price && only.pricedOn && accounts > 1
          ? t('varies')
          : undefined,
      ),
      context: only?.pricedOn
        ? t('on {{date}}', { date: shortDay(only.pricedOn) })
        : t('no price date'),
    },
    {
      key: 'quantity',
      label: t('Quantity'),
      figure: plain(quantities ? <Private>{quantities}</Private> : null),
      context: t('in {{count}} accounts', {
        count: accounts,
        defaultValue_one: 'in {{count}} account',
      }),
    },
    {
      key: 'share',
      label: t('Share of portfolio'),
      figure: plain(
        share === null ? null : (
          <>
            {formatPercent(share)}
            {isSharePartial && (
              <span role="img" aria-label={t('partial')}>
                *
              </span>
            )}
          </>
        ),
      ),
      context: isSharePartial
        ? t('of what has a value')
        : t('of every account'),
    },
    {
      key: 'average',
      label: t('Average cost'),
      figure: plain(
        only?.averageCost ? formatPrice(only.averageCost, currencyCode) : null,
      ),
      context:
        figures.cost.value === null
          ? t('no cost basis reported')
          : figures.cost.missing > figures.costShorts
            ? t('{{count}} costs unknown', {
                count: figures.cost.missing - figures.costShorts,
                defaultValue_one: '{{count}} cost unknown',
              })
            : figures.costShorts > 0
              ? t('held both long and short')
              : t('for each share'),
    },
    {
      key: 'cost',
      label: t('Total cost'),
      figure: (
        <CostAmount
          sum={figures.cost}
          costFrom={figures.costFrom}
          money={money}
          held={only?.quantity}
        />
      ),
      context:
        figures.cost.missing > figures.costShorts && figures.costFrom.gap
          ? basisGapSentence(t, figures.costFrom.gap, longDay, month)
          : figures.costFrom.derived > 0
            ? t('calculated from your trades, first in first out')
            : t('as the broker reports it'),
    },
    {
      key: 'gain',
      label: t('Unrealized gain'),
      figure: <Amount sum={figures.gain} money={money} isChange />,
      context:
        signed(percentOf(figures.gain.value, figures.gainBase)) ??
        (figures.cost.value === null
          ? t('needs the cost')
          : figures.value.value === null
            ? t('needs a price')
            : t('not worked out for a short')),
    },
  ];
  return (
    <SummaryFigures
      label={label}
      valueLabel={t('Value')}
      value={{
        ...figures.value,
        missing: figures.value.missing + figures.splitSuspects,
      }}
      valueNote={
        join(
          figures.value.missing > 0 && t('a part of it has no price'),
          figures.splitSuspects > 0 &&
            t('uncertain until the next trading day'),
        ) || null
      }
      money={money}
      cells={cells}
    />
  );
}
