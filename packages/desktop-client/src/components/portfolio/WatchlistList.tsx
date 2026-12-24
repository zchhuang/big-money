import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Select } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { toneOf } from './Amount';
import { formatPercent, formatPrice } from './portfolioFigures';
import { holdingPath, PortfolioLink, securityPath } from './PortfolioLink';
import { WatchlistItemEditor } from './WatchlistItemEditor';
import type { WatchlistSortKey } from './watchlistRows';
import { watchlistSortLabel } from './watchlistSortLabel';
import type { WatchlistViewProps } from './WatchlistTable';
import { decimalOfMoney, distanceText, targetText } from './watchlistText';

const SORTS: readonly WatchlistSortKey[] = [
  'added',
  'symbol',
  'price',
  'day',
  'target',
  'held',
  'note',
];

/**
 * A watchlist on a phone: two lines a ticker, its price and day change on
 * the first, its target, whether it is held and the note on the second.
 */
export function WatchlistList({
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
  const dim = { color: theme.pageTextSubdued, fontSize: 12 };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <span style={dim}>
          <Trans>Sort by</Trans>
        </span>
        <Select
          value={sort.key}
          onChange={key => onSort(key)}
          options={SORTS.map(key => [key, watchlistSortLabel(t, key)] as const)}
        />
      </View>
      <ul
        aria-label={name}
        style={{ listStyle: 'none', margin: 0, padding: 0 }}
      >
        {rows.map(({ item, quote, day, toTarget, holdingId }) => {
          const second = [
            item.target
              ? `${targetText(
                  t,
                  item.target.direction,
                  decimalOfMoney(item.target.price),
                )}${toTarget ? ` · ${distanceText(t, toTarget)}` : ''}`
              : null,
          ].filter(Boolean);
          return (
            <li
              key={item.id}
              aria-label={item.symbol}
              style={{
                borderTop: `1px solid ${theme.tableBorder}`,
                padding: '8px 0',
              }}
            >
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'baseline',
                      gap: 10,
                    }}
                  >
                    <span style={{ fontWeight: 600, flex: 1 }}>
                      <PortfolioLink to={securityPath(item.symbol)}>
                        {item.symbol}
                      </PortfolioLink>
                    </span>
                    <span style={styles.tnum}>
                      {quote
                        ? formatPrice(quote.price, quote.price.code)
                        : t('unknown')}
                    </span>
                    <span
                      style={{
                        ...styles.tnum,
                        minWidth: 64,
                        textAlign: 'right',
                        color: day
                          ? toneOf(BigInt(day.amount.units))
                          : theme.pageTextSubdued,
                      }}
                    >
                      {day
                        ? formatPercent(day.percent, {
                            digits: 2,
                            signed: true,
                          })
                        : '—'}
                    </span>
                  </View>
                  <View
                    style={{
                      ...dim,
                      flexDirection: 'row',
                      gap: 6,
                      minWidth: 0,
                    }}
                  >
                    {second.length > 0 && <span>{second.join(' · ')}</span>}
                    {holdingId && (
                      <PortfolioLink to={holdingPath(holdingId)}>
                        <Trans>Held</Trans>
                      </PortfolioLink>
                    )}
                    {item.note && (
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.note}
                      </span>
                    )}
                  </View>
                </View>
                <Button
                  variant="bare"
                  aria-label={t('Edit {{symbol}}', { symbol: item.symbol })}
                  aria-expanded={editingId === item.id}
                  onPress={() => onEdit(editingId === item.id ? null : item.id)}
                  style={{ minHeight: 44, minWidth: 44, ...dim }}
                >
                  <Trans>Edit</Trans>
                </Button>
              </View>
              {editingId === item.id && (
                <WatchlistItemEditor
                  item={item}
                  onSave={change => onSave(item.id, change)}
                  onRemove={() => onRemove(item.id)}
                  onCancel={() => onEdit(null)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </View>
  );
}
