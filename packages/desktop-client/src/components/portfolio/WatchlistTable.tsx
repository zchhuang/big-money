import { Fragment } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type { WatchlistItemChange } from '@actual-app/core/types/models';
import { css } from '@emotion/css';

import { toneOf } from './Amount';
import { assetTypeLabel } from './assetTypeLabel';
import { PlanOrderButton } from './PlanOrderButton';
import { formatPercent, formatPrice } from './portfolioFigures';
import { holdingPath, PortfolioLink, securityPath } from './PortfolioLink';
import { WatchlistHeading } from './WatchlistHeading';
import { WatchlistItemEditor } from './WatchlistItemEditor';
import type {
  WatchlistRow,
  WatchlistSort,
  WatchlistSortKey,
} from './watchlistRows';
import { decimalOfMoney, distanceText, targetText } from './watchlistText';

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
    verticalAlign: 'baseline',
  },
  '& thead th': {
    borderTop: 0,
    color: theme.pageTextSubdued,
    fontSize: 12,
  },
  '& tr > :first-child': { paddingLeft: 0, textAlign: 'left' },
  '& [data-text]': { textAlign: 'left' },
  '& td[data-note]': {
    maxWidth: 280,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
});

export type WatchlistViewProps = {
  name: string;
  rows: readonly WatchlistRow[];
  sort: WatchlistSort;
  onSort: (key: WatchlistSortKey) => void;
  editingId: string | null;
  onEdit: (id: string | null) => void;
  onSave: (id: string, change: WatchlistItemChange) => void;
  onRemove: (id: string) => void;
};

/** A watchlist as a table: every figure in its own column, sortable. */
export function WatchlistTable({
  name,
  rows,
  sort,
  onSort,
  editingId,
  onEdit,
  onSave,
  onRemove,
}: WatchlistViewProps) {
  const { t } = useTranslation();
  const dim = { color: theme.pageTextSubdued };
  const unknown = <span style={dim}>{t('unknown')}</span>;
  const none = <span style={dim}>—</span>;
  const columns = 8;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className={tableClass} aria-label={name}>
        <thead>
          <tr>
            <th scope="col">
              <WatchlistHeading column="symbol" sort={sort} onSort={onSort} />
            </th>
            <th scope="col">
              <WatchlistHeading column="price" sort={sort} onSort={onSort} />
            </th>
            <th scope="col">
              <WatchlistHeading column="day" sort={sort} onSort={onSort} />
            </th>
            <th scope="col">
              <Trans>Target</Trans>
            </th>
            <th scope="col">
              <WatchlistHeading column="target" sort={sort} onSort={onSort} />
            </th>
            <th scope="col" data-text>
              <WatchlistHeading column="held" sort={sort} onSort={onSort} />
            </th>
            <th scope="col" data-text>
              <WatchlistHeading column="note" sort={sort} onSort={onSort} />
            </th>
            <th scope="col">
              <span style={styles.visuallyHidden}>
                <Trans>Edit</Trans>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => {
            const { item, quote, day, toTarget, holdingId } = row;
            const code = quote?.price.code ?? 'USD';
            return (
              <Fragment key={item.id}>
                <tr aria-label={item.symbol}>
                  <th scope="row" style={{ fontWeight: 600 }}>
                    <PortfolioLink to={securityPath(item.symbol)}>
                      {item.symbol}
                    </PortfolioLink>{' '}
                    <span style={{ ...dim, fontSize: 12, fontWeight: 400 }}>
                      {assetTypeLabel(t, item.assetType)}
                    </span>
                  </th>
                  <td style={styles.tnum}>
                    {quote ? formatPrice(quote.price, code) : unknown}
                  </td>
                  <td
                    style={{
                      ...styles.tnum,
                      color: day ? toneOf(BigInt(day.amount.units)) : undefined,
                    }}
                  >
                    {day
                      ? formatPercent(day.percent, { digits: 2, signed: true })
                      : unknown}
                  </td>
                  <td style={styles.tnum}>
                    {item.target
                      ? targetText(
                          t,
                          item.target.direction,
                          decimalOfMoney(item.target.price),
                        )
                      : none}
                  </td>
                  <td
                    style={{
                      ...styles.tnum,
                      color: toTarget?.isReached ? theme.pageText : undefined,
                      fontWeight: toTarget?.isReached ? 600 : undefined,
                    }}
                  >
                    {toTarget
                      ? distanceText(t, toTarget)
                      : item.target
                        ? unknown
                        : none}
                  </td>
                  <td data-text>
                    {holdingId ? (
                      <PortfolioLink to={holdingPath(holdingId)}>
                        <Trans>Held</Trans>
                      </PortfolioLink>
                    ) : (
                      none
                    )}
                  </td>
                  <td data-text data-note title={item.note ?? undefined}>
                    {item.note ?? none}
                  </td>
                  <td>
                    <PlanOrderButton
                      symbol={item.symbol}
                      assetType={item.assetType}
                      watchlistItemId={item.id}
                      isBare
                    />
                    <Button
                      variant="bare"
                      aria-label={t('Edit {{symbol}}', { symbol: item.symbol })}
                      aria-expanded={editingId === item.id}
                      onPress={() =>
                        onEdit(editingId === item.id ? null : item.id)
                      }
                      style={{ fontSize: 12, color: theme.pageTextSubdued }}
                    >
                      <Trans>Edit</Trans>
                    </Button>
                  </td>
                </tr>
                {editingId === item.id && (
                  <tr>
                    <td colSpan={columns} data-text>
                      <WatchlistItemEditor
                        item={item}
                        onSave={change => onSave(item.id, change)}
                        onRemove={() => onRemove(item.id)}
                        onCancel={() => onEdit(null)}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
