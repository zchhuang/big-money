import { Fragment, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import { css } from '@emotion/css';

import { DropLine } from '#components/reorder/DropLine';
import { Grip } from '#components/reorder/Grip';
import {
  REORDER_ROOT,
  reorderItem,
  useReorder,
} from '#components/reorder/useReorder';
import { useLocale } from '#hooks/useLocale';

import { Amount, toneOf } from './Amount';
import { CostAmount } from './CostAmount';
import { dayUnknownLabel, sinceLabel } from './dayChangeText';
import { holdingLabel } from './holdingLabel';
import { HoldingName } from './HoldingName';
import { percentOf, shownDay } from './holdingRows';
import type { Figures, HoldingRow } from './holdingRows';
import type { HoldingsProps } from './HoldingsTable';
import { OptionTabs } from './OptionTabs';
import { formatPercent, formatPrice, formatQuantity } from './portfolioFigures';
import { Private } from './Private';

type Second = 'day' | 'gain' | 'cost' | 'share';

// All of a holding's line opens its page, not only the ticker: the link's
// area lies over the figures too.
const rowClass = css({
  position: 'relative',
  '& a::after': { content: '""', position: 'absolute', inset: 0, zIndex: 1 },
});

const rowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 12,
  padding: '10px 0',
  borderTop: `1px solid ${theme.tableBorder}`,
};

/**
 * The holdings on a phone: each one's value, and under it the one figure
 * chosen above the list.
 */
export function HoldingsList({
  groups,
  total,
  whole,
  day,
  currency,
  money,
  sort,
  names,
  onReorderRows,
}: HoldingsProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [chosen, setSecond] = useState<Second>('gain');
  const { draggedId, line, gripFor } = useReorder(
    groups.map(({ rows }) => rows.map(({ key }) => key)),
    onReorderRows,
  );
  // Sorted by the day's move, the list shows it.
  const isDaySort = ['day', 'dayPercent', 'move'].includes(sort.key);
  const second = isDaySort ? 'day' : chosen;
  const shortDay = (date: string) => monthUtils.format(date, 'MMM d', locale);
  const dim = { color: theme.pageTextSubdued };

  function secondFigure(figures: Figures, row: HoldingRow | null) {
    if (second === 'share') {
      const share = percentOf(figures.value.value, whole);
      return (
        <span style={{ ...styles.tnum, ...dim }}>
          {share === null ? t('unknown') : formatPercent(share)}
        </span>
      );
    }
    if (row?.kind === 'cash') return <span style={dim}>—</span>;
    if (second === 'cost') {
      return (
        <span style={dim}>
          <CostAmount
            sum={figures.cost}
            costFrom={figures.costFrom}
            money={money}
            held={row?.quantity}
          />
          {row?.averageCost && (
            <span style={styles.tnum}>
              {' '}
              @ {formatPrice(row.averageCost, currency.code)}
            </span>
          )}
        </span>
      );
    }
    const { sum, base, since } =
      second === 'day'
        ? shownDay(figures)
        : { sum: figures.gain, base: figures.gainBase, since: null };
    const percent = percentOf(sum.value, base);
    return (
      <span>
        <Amount
          sum={sum}
          money={money}
          isChange
          unknown={
            second === 'day'
              ? dayUnknownLabel(t, { ...figures, ...row }, day, shortDay)
              : undefined
          }
        />
        {percent !== null && (
          <span style={{ ...styles.tnum, color: toneOf(sum.value) }}>
            {' '}
            {formatPercent(percent, {
              signed: true,
              digits: second === 'day' ? 2 : 1,
            })}
          </span>
        )}
        {since !== null && (
          <span style={dim}> {sinceLabel(t, since, shortDay)}</span>
        )}
      </span>
    );
  }
  function amounts(figures: Figures, row: HoldingRow | null) {
    return (
      <View style={{ alignItems: 'flex-end', flexShrink: 0, gap: 2 }}>
        <Amount sum={figures.value} money={money} />
        <span style={{ fontSize: 12 }}>{secondFigure(figures, row)}</span>
      </View>
    );
  }

  return (
    <View>
      <OptionTabs
        label={t('Second figure')}
        options={[
          { value: 'day', label: t('Day') },
          { value: 'gain', label: t('Gain') },
          { value: 'cost', label: t('Cost') },
          { value: 'share', label: t('Share') },
        ]}
        value={second}
        onChange={setSecond}
      />
      <ul
        {...REORDER_ROOT}
        aria-label={t('Holdings')}
        style={{ margin: 0, padding: 0, listStyle: 'none' }}
      >
        {groups.map(group => (
          <Fragment key={group.id}>
            {group.label !== null && (
              <li style={{ ...rowStyle, fontWeight: 600 }}>
                <span>{group.label}</span>
                {amounts(group.total, null)}
              </li>
            )}
            {group.rows.map(row => (
              <li
                key={row.key}
                className={rowClass}
                {...reorderItem(row.key)}
                style={{
                  ...rowStyle,
                  opacity: draggedId === row.key ? 0.5 : undefined,
                }}
              >
                {/* A finger would find it in the way of a list sorted by a figure. */}
                {sort.key === 'custom' && (
                  <Grip
                    grip={gripFor(row.key)}
                    name={holdingLabel(t, row)}
                    isAlwaysShown
                    style={{
                      flexShrink: 0,
                      width: 44,
                      margin: '-10px -14px -10px -19px',
                      zIndex: 2,
                    }}
                  />
                )}
                <View
                  style={{ flex: 1, minWidth: 0, gap: 2, position: 'static' }}
                >
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <HoldingName row={row} />
                  </span>
                  <span style={{ ...styles.tnum, ...dim, fontSize: 12 }}>
                    {row.quantity && row.price ? (
                      <Private>
                        {`${formatQuantity(row.quantity)} × ${formatPrice(row.price, currency.code)}`}
                      </Private>
                    ) : (
                      row.accountIds.map(id => names.get(id) ?? '').join(', ')
                    )}
                  </span>
                </View>
                {amounts(row, row)}
              </li>
            ))}
          </Fragment>
        ))}
        <li style={{ ...rowStyle, fontWeight: 600 }}>
          <span>
            <Trans>Total</Trans>
          </span>
          {amounts(total, null)}
        </li>
      </ul>
      <DropLine place={line} />
    </View>
  );
}
