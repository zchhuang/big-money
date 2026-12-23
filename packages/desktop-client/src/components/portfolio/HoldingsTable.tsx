import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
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
import type {
  Figures,
  HoldingRow,
  RowGroup,
  Sort,
  SortKey,
} from './holdingRows';
import { formatPercent, formatPrice, formatQuantity } from './portfolioFigures';
import { Private } from './Private';
import { sortLabel } from './sortLabel';
import type { MoneyFormat, PortfolioCurrency } from './usePortfolioMoney';

const GRIP_ROOM = 14;
const gripStyle = {
  position: 'absolute',
  left: -GRIP_ROOM,
  top: 0,
  bottom: 0,
  width: GRIP_ROOM - 2,
} as const;

const tableClass = css({
  width: '100%',
  borderCollapse: 'separate',
  borderSpacing: 0,
  fontSize: 13,
  '& th, & td': {
    borderTop: `1px solid ${theme.tableBorder}`,
    padding: '8px 0 8px 14px',
    textAlign: 'right',
    whiteSpace: 'nowrap',
    fontWeight: 400,
  },
  '& thead th': {
    borderTop: 0,
    color: theme.pageTextSubdued,
    fontSize: 12,
  },
  // The names stay in place while the figures scroll. The shadow
  // covers the figures in the room left of the names, where the grips are.
  '& tr > :first-child': {
    position: 'sticky',
    left: 0,
    paddingLeft: 0,
    paddingRight: 8,
    textAlign: 'left',
    backgroundColor: theme.pageBackground,
    boxShadow: `-${GRIP_ROOM}px 0 0 ${theme.pageBackground}`,
  },
  '& tbody tr > :first-child': {
    maxWidth: 260,
    // Cuts a long name short, but not the grip beside it.
    overflow: 'clip',
    overflowClipMargin: GRIP_ROOM,
    textOverflow: 'ellipsis',
  },
  '& [data-held-in]': { textAlign: 'left' },
  '& tfoot th, & tfoot td, & tr[data-group] th, & tr[data-group] td': {
    fontWeight: 600,
  },
});

export type HoldingsProps = {
  groups: ReadonlyArray<RowGroup & { label: string | null }>;
  total: Figures;
  whole: bigint | null;
  day: string | null;
  currency: PortfolioCurrency;
  money: MoneyFormat;
  sort: Sort;
  names: ReadonlyMap<string, string>;
  /** One group's rows by key, in their new order. */
  onReorderRows: (keys: readonly string[]) => void;
};

// In the order they are shown. A share sorts as the value does.
const COLUMNS: ReadonlyArray<SortKey | 'priced' | 'share' | 'heldIn'> = [
  'name',
  'quantity',
  'price',
  'priced',
  'day',
  'dayPercent',
  'value',
  'share',
  'averageCost',
  'cost',
  'gain',
  'gainPercent',
  'heldIn',
];

export function HoldingsTable({
  groups,
  total,
  whole,
  day,
  currency,
  money,
  sort,
  names,
  label,
  onSort,
  onReorderRows,
  onReorderGroups,
}: HoldingsProps & {
  label: string;
  onSort: (key: SortKey) => void;
  onReorderGroups: (ids: readonly string[]) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const dim = { color: theme.pageTextSubdued };
  const rowOrder = useReorder(
    groups.map(({ rows }) => rows.map(({ key }) => key)),
    onReorderRows,
  );
  const groupOrder = useReorder([groups.map(({ id }) => id)], onReorderGroups);
  // With one account, every holding is in it.
  const isHeldInShown = names.size > 1;
  const columns = COLUMNS.filter(
    column => column !== 'heldIn' || isHeldInShown,
  );

  function percent(
    part: bigint | null,
    base: bigint | null,
    options?: { digits?: number; signed?: boolean },
  ) {
    const value = percentOf(part, base);
    return value === null ? null : formatPercent(value, options);
  }
  /** The cells a holding, a group and the total share. */
  const shortDay = (date: string) =>
    monthUtils.format(
      date,
      day?.slice(0, 4) === date.slice(0, 4) ? 'MMM d' : 'MMM d, yyyy',
      locale,
    );
  function figureCells(
    figures: Figures &
      Partial<Pick<HoldingRow, 'dayGap' | 'pricedOn' | 'quantity'>>,
    isCash: boolean,
    averageCost: ReactNode,
  ) {
    const none = <span style={dim}>—</span>;
    const shown = shownDay(figures);
    return (
      <>
        <td>
          {isCash ? (
            none
          ) : (
            <Amount
              sum={shown.sum}
              money={money}
              isChange
              unknown={dayUnknownLabel(t, figures, day, shortDay)}
            />
          )}
        </td>
        <td style={{ ...styles.tnum, color: toneOf(shown.sum.value) }}>
          {percent(shown.sum.value, shown.base, {
            digits: 2,
            signed: true,
          })}
          {shown.since !== null && (
            <span style={{ ...dim, fontSize: 12 }}>
              {' '}
              {sinceLabel(t, shown.since, shortDay)}
            </span>
          )}
        </td>
        <td>
          <Amount sum={figures.value} money={money} />
        </td>
        <td style={styles.tnum}>
          {percent(figures.value.value, whole) ?? (
            <span style={dim}>{t('unknown')}</span>
          )}
        </td>
        <td style={styles.tnum}>{isCash ? none : averageCost}</td>
        <td>
          {isCash ? (
            none
          ) : (
            <CostAmount
              sum={figures.cost}
              costFrom={figures.costFrom}
              money={money}
              held={figures.quantity}
            />
          )}
        </td>
        <td>
          {isCash ? none : <Amount sum={figures.gain} money={money} isChange />}
        </td>
        <td style={{ ...styles.tnum, color: toneOf(figures.gain.value) }}>
          {percent(figures.gain.value, figures.gainBase, { signed: true })}
        </td>
      </>
    );
  }
  function isOnlyCash(rows: readonly HoldingRow[]) {
    return rows.every(({ kind }) => kind === 'cash');
  }
  function heading(column: (typeof COLUMNS)[number]) {
    if (column === 'priced') return <Trans>Priced</Trans>;
    if (column === 'share') return <Trans>Share</Trans>;
    if (column === 'heldIn') return <Trans>Held in</Trans>;
    const isSorted = sort.key === column;
    return (
      <Button
        variant="bare"
        onPress={() => onSort(column)}
        style={{
          display: 'inline-flex',
          margin: '-4px -5px',
          padding: '4px 5px',
          fontSize: 12,
          whiteSpace: 'nowrap',
          color: isSorted ? theme.pageText : theme.pageTextSubdued,
          fontWeight: isSorted ? 600 : 400,
        }}
      >
        {sortLabel(t, column)}
        {isSorted && (
          <span aria-hidden="true">{sort.isDescending ? ' ↓' : ' ↑'}</span>
        )}
      </Button>
    );
  }

  return (
    <div
      role="group"
      aria-label={label}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      style={{
        overflowX: 'auto',
        marginLeft: -GRIP_ROOM,
        paddingLeft: GRIP_ROOM,
      }}
    >
      <table {...REORDER_ROOT} className={tableClass} aria-label={label}>
        <thead>
          <tr>
            {columns.map(column => (
              <th
                key={column}
                scope="col"
                data-held-in={column === 'heldIn' ? '' : undefined}
                aria-sort={
                  sort.key !== column
                    ? undefined
                    : sort.isDescending
                      ? 'descending'
                      : 'ascending'
                }
              >
                {heading(column)}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map(group => (
          <tbody
            key={group.id}
            {...reorderItem(group.id)}
            style={{
              opacity: groupOrder.draggedId === group.id ? 0.5 : undefined,
            }}
          >
            {group.label !== null && (
              <tr data-group="">
                <th scope="rowgroup">
                  {group.label}{' '}
                  <span style={{ ...dim, fontWeight: 400 }}>
                    {t('{{count}} holdings', {
                      count: group.rows.length,
                      defaultValue_one: '{{count}} holding',
                    })}
                  </span>
                  <Grip
                    grip={groupOrder.gripFor(group.id)}
                    name={group.label}
                    style={gripStyle}
                  />
                </th>
                <td />
                <td />
                <td />
                {figureCells(group.total, isOnlyCash(group.rows), null)}
                {isHeldInShown && <td />}
              </tr>
            )}
            {group.rows.map(row => {
              const isCash = row.kind === 'cash';
              return (
                <tr
                  key={row.key}
                  {...reorderItem(row.key)}
                  style={{
                    opacity: rowOrder.draggedId === row.key ? 0.5 : undefined,
                  }}
                >
                  <th scope="row" title={row.name ?? undefined}>
                    <HoldingName row={row} />
                    <Grip
                      grip={rowOrder.gripFor(row.key)}
                      name={holdingLabel(t, row)}
                      style={gripStyle}
                    />
                  </th>
                  <td style={styles.tnum}>
                    {row.quantity ? (
                      <Private>{formatQuantity(row.quantity)}</Private>
                    ) : (
                      <span style={dim}>—</span>
                    )}
                  </td>
                  <td style={styles.tnum}>
                    {row.price ? (
                      formatPrice(row.price, currency.code)
                    ) : (
                      <span style={dim}>
                        {isCash
                          ? '—'
                          : row.pricedOn && row.accountIds.length > 1
                            ? t('varies')
                            : t('unknown')}
                      </span>
                    )}
                  </td>
                  <td
                    style={{
                      ...styles.tnum,
                      // A price behind the others stands out.
                      color:
                        row.waiting > 0
                          ? theme.pageText
                          : theme.pageTextSubdued,
                    }}
                  >
                    {row.pricedOn
                      ? monthUtils.format(
                          row.pricedOn,
                          day?.slice(0, 4) === row.pricedOn.slice(0, 4)
                            ? 'MMM d'
                            : 'MMM d, yyyy',
                          locale,
                        )
                      : isCash
                        ? '—'
                        : t('unknown')}
                  </td>
                  {figureCells(
                    row,
                    isCash,
                    row.averageCost ? (
                      formatPrice(row.averageCost, currency.code)
                    ) : (
                      <span style={dim}>{t('unknown')}</span>
                    ),
                  )}
                  {isHeldInShown && (
                    <td data-held-in="" style={dim}>
                      {row.accountIds.map(id => names.get(id) ?? '').join(', ')}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        ))}
        <tfoot>
          <tr>
            <th scope="row">
              <Trans>Total</Trans>
            </th>
            <td />
            <td />
            <td />
            {figureCells(
              total,
              groups.every(({ rows }) => isOnlyCash(rows)),
              null,
            )}
            {isHeldInShown && <td />}
          </tr>
        </tfoot>
      </table>
      <DropLine place={rowOrder.line ?? groupOrder.line} />
    </div>
  );
}
