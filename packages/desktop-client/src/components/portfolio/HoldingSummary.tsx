import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { percentOf, totalOf } from './holdingRows';
import type { HoldingRow } from './holdingRows';
import { formatPercent, formatPrice, formatQuantity } from './portfolioFigures';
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
  money: MoneyFormat;
};

/** One holding in seven figures, at every account together. */
export function HoldingSummary({
  label,
  rows,
  day,
  share,
  money,
}: HoldingSummaryProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const figures = totalOf(rows);
  const only = rows.length === 1 ? rows[0] : null;
  const accounts = new Set(rows.flatMap(({ accountIds }) => accountIds)).size;

  const shortDay = (date: string) => monthUtils.format(date, 'MMM d', locale);
  const join = (...parts: Array<string | null | false>) =>
    parts.filter(Boolean).join(', ');
  const signed = (percent: number | null, digits?: number) =>
    percent === null ? null : formatPercent(percent, { signed: true, digits });
  const plain = (figure: string | null, missing = t('unknown')) => (
    <span
      style={{
        ...styles.tnum,
        color: figure === null ? theme.pageTextSubdued : undefined,
      }}
    >
      {figure ?? missing}
    </span>
  );

  const cells: SummaryCell[] = [
    {
      key: 'day',
      label:
        day === null
          ? t('Day change')
          : t('Day change, {{date}}', { date: shortDay(day) }),
      figure: <Amount sum={figures.day} money={money} isChange />,
      context:
        figures.day.value === null
          ? t('needs two days of prices in a row')
          : join(
              signed(percentOf(figures.day.value, figures.dayBase), 2),
              figures.day.missing > 0 &&
                t('{{count}} unknown', { count: figures.day.missing }),
            ),
    },
    {
      key: 'price',
      label: t('Price'),
      figure: plain(
        only?.price ? formatPrice(only.price) : null,
        only && !only.price && only.priceAsOf && accounts > 1
          ? t('varies')
          : undefined,
      ),
      context: only?.priceAsOf
        ? t('on {{date}}', { date: shortDay(only.priceAsOf) })
        : t('no price date'),
    },
    {
      key: 'quantity',
      label: t('Quantity'),
      figure: plain(
        rows
          .map(
            ({ quantity, isShort }) =>
              quantity &&
              (isShort
                ? t('{{quantity}} short', {
                    quantity: formatQuantity(quantity),
                  })
                : formatQuantity(quantity)),
          )
          .filter(Boolean)
          .join(', ') || null,
      ),
      context: t('in {{count}} accounts', {
        count: accounts,
        defaultValue_one: 'in {{count}} account',
      }),
    },
    {
      key: 'share',
      label: t('Share of portfolio'),
      figure: plain(share === null ? null : formatPercent(share)),
      context: t('of every account'),
    },
    {
      key: 'average',
      label: t('Average cost'),
      figure: plain(only?.averageCost ? formatPrice(only.averageCost) : null),
      context:
        figures.cost.value === null
          ? t('no cost basis reported')
          : figures.cost.missing > 0
            ? t('{{count}} costs unknown', {
                count: figures.cost.missing,
                defaultValue_one: '{{count}} cost unknown',
              })
            : t('for each share'),
    },
    {
      key: 'cost',
      label: t('Total cost'),
      figure: <Amount sum={figures.cost} money={money} />,
      context: t('as the broker reports it'),
    },
    {
      key: 'gain',
      label: t('Unrealized gain'),
      figure: <Amount sum={figures.gain} money={money} isChange />,
      context:
        signed(percentOf(figures.gain.value, figures.cost.value)) ??
        t('needs the cost'),
    },
  ];
  return (
    <SummaryFigures
      label={label}
      valueLabel={t('Value')}
      value={figures.value}
      valueNote={
        figures.value.missing > 0 ? t('a part of it has no price') : null
      }
      money={money}
      cells={cells}
    />
  );
}
