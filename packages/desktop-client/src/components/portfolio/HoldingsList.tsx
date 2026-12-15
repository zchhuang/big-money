import { Fragment, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { css } from '@emotion/css';

import { Amount, toneOf } from './Amount';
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
  currency,
  money,
  names,
}: HoldingsProps) {
  const { t } = useTranslation();
  const [second, setSecond] = useState<Second>('gain');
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
          <Amount sum={figures.cost} money={money} />
          {row?.averageCost && (
            <span style={styles.tnum}>
              {' '}
              @ {formatPrice(row.averageCost, currency.code)}
            </span>
          )}
        </span>
      );
    }
    const { sum, base } =
      second === 'day'
        ? shownDay(figures)
        : { sum: figures.gain, base: figures.gainBase };
    const percent = percentOf(sum.value, base);
    return (
      <span>
        <Amount
          sum={sum}
          money={money}
          isChange
          unknown={
            second === 'day' &&
            figures.waiting > 0 &&
            figures.waiting === figures.day.missing
              ? t('not yet')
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
              <li key={row.key} className={rowClass} style={rowStyle}>
                <View style={{ minWidth: 0, gap: 2, position: 'static' }}>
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
    </View>
  );
}
