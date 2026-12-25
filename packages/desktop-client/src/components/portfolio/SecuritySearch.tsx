import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { MarketInstrument } from '@actual-app/core/types/models';
import { css } from '@emotion/css';
import { useQuery } from '@tanstack/react-query';

import { assetTypeLabel } from './assetTypeLabel';
import { MarketGapNote } from './MarketGapNote';
import { holdingOf } from './marketPrices';
import { securityPath } from './PortfolioLink';
import { marketQueries, portfolioQueries } from './queries';

/** Each search spends one of the key's requests: wait for a pause. */
const PAUSE_MS = 400;
const MAX_SHOWN = 8;

const rowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '8px 10px',
  minHeight: 40,
  color: theme.pageText,
  textDecoration: 'none',
  borderTop: `1px solid ${theme.tableBorder}`,
  '&:hover, &:focus-visible': {
    backgroundColor: theme.tableRowBackgroundHover,
  },
});

type SecuritySearchProps = {
  /**
   * Picks a result instead of opening its page (a watchlist's "Add"); the
   * field is then emptied, and `?q=` is not read.
   */
  onPick?: (instrument: MarketInstrument) => void;
  /** Said on a picked result, such as "In this list". */
  pickedLabel?: (instrument: MarketInstrument) => string | null;
  label?: string;
  placeholder?: string;
};

/**
 * Look up any US stock, ETF or mutual fund by ticker or name (W5.8), held or
 * not. Each result opens its own page and says whether it is held, by
 * ticker and kind (L034). `?q=` fills it in, as app search does.
 */
export function SecuritySearch({
  onPick,
  pickedLabel,
  label,
  placeholder,
}: SecuritySearchProps = {}) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const asked = onPick ? '' : (params.get('q') ?? '');
  const [text, setText] = useState(asked);
  const [query, setQuery] = useState(asked.trim());
  // App search can fill it in again while the page is open.
  useEffect(() => {
    if (asked) setText(asked);
  }, [asked]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const search = useQuery({
    ...marketQueries.search(query),
    enabled: query.length > 0,
  });
  const holdings = useQuery(portfolioQueries.holdings());
  const positions =
    holdings.data?.kind === 'ready' ? holdings.data.portfolio.positions : [];
  const found =
    search.data?.kind === 'ready'
      ? search.data.result.instruments.slice(0, MAX_SHOWN)
      : [];

  return (
    <View
      role="search"
      aria-label={label ?? t('Look up a security')}
      style={{ gap: 6 }}
    >
      <Input
        type="search"
        aria-label={label ?? t('Look up a stock, ETF or fund')}
        placeholder={
          placeholder ?? t('Look up any stock, ETF or fund by ticker or name')
        }
        value={text}
        onChangeValue={setText}
        style={{ maxWidth: 480 }}
      />
      {query.length > 0 && (
        <View aria-live="polite" style={{ maxWidth: 480 }}>
          {search.isPending ? (
            <span
              role="status"
              style={{ fontSize: 12, color: theme.pageTextSubdued }}
            >
              <Trans>Looking…</Trans>
            </span>
          ) : search.data?.kind === 'none' ? (
            <MarketGapNote reason={search.data.reason} symbol={query} />
          ) : found.length === 0 ? (
            <span
              role="status"
              style={{ fontSize: 12, color: theme.pageTextSubdued }}
            >
              <Trans>No US stock, ETF or mutual fund matches.</Trans>
            </span>
          ) : (
            <ul
              aria-label={t('Securities found')}
              style={{ listStyle: 'none', margin: 0, padding: 0 }}
            >
              {found.map(instrument => {
                const isHeld =
                  holdingOf(
                    positions,
                    instrument.symbol,
                    instrument.assetType,
                  ) !== null;
                const detail = [
                  assetTypeLabel(t, instrument.assetType),
                  instrument.exchange,
                  instrument.isActive ? null : t('no longer traded'),
                ]
                  .filter(Boolean)
                  .join(' · ');
                const picked = pickedLabel?.(instrument) ?? null;
                const content: ReactNode = (
                  <>
                    <span
                      style={{
                        ...styles.tnum,
                        fontWeight: 600,
                        minWidth: 56,
                      }}
                    >
                      {instrument.symbol}
                    </span>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {instrument.name ?? instrument.symbol}
                      </span>
                      {detail && (
                        <span
                          style={{
                            fontSize: 12,
                            color: theme.pageTextSubdued,
                          }}
                        >
                          {detail}
                        </span>
                      )}
                    </View>
                    {isHeld && (
                      <span
                        style={{
                          fontSize: 12,
                          padding: '1px 6px',
                          borderRadius: 4,
                          border: `1px solid ${theme.tableBorder}`,
                          color: theme.pageTextSubdued,
                        }}
                      >
                        <Trans>Held</Trans>
                      </span>
                    )}
                    {picked && (
                      <span
                        style={{ fontSize: 12, color: theme.pageTextSubdued }}
                      >
                        {picked}
                      </span>
                    )}
                  </>
                );
                return (
                  <li key={instrument.symbol}>
                    {onPick ? (
                      <Button
                        variant="bare"
                        className={rowClass}
                        aria-label={t('Add {{symbol}}', {
                          symbol: instrument.symbol,
                        })}
                        isDisabled={picked !== null}
                        onPress={() => {
                          onPick(instrument);
                          setText('');
                          setQuery('');
                        }}
                        style={{
                          width: '100%',
                          justifyContent: 'flex-start',
                          borderRadius: 0,
                          textAlign: 'left',
                        }}
                      >
                        {content}
                      </Button>
                    ) : (
                      <Link
                        to={securityPath(instrument.symbol)}
                        className={rowClass}
                      >
                        {content}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </View>
      )}
    </View>
  );
}
