import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

const linkClass = css({
  color: 'inherit',
  textDecoration: 'underline',
  textDecorationColor: theme.pageTextSubdued,
  textUnderlineOffset: 3,
  '&:hover': { textDecorationColor: theme.pageText },
});

export function accountPath(accountId: string) {
  return `/portfolio/accounts/${encodeURIComponent(accountId)}`;
}

export function holdingPath(holdingId: string) {
  return `/portfolio/holdings/${encodeURIComponent(holdingId)}`;
}

/** Any stock's, ETF's or fund's page, by its ticker, held or not. */
export function securityPath(symbol: string) {
  return `/portfolio/securities/${encodeURIComponent(symbol)}`;
}

/** The user's watchlists. */
export const WATCHLISTS_PATH = '/portfolio/watchlists';

/** The user's trade log. */
export const ORDERS_PATH = '/portfolio/orders';

/** The trade log with a new order for this ticker open, filled in. */
export function planOrderPath(plan: {
  symbol: string;
  assetType: string | null;
  watchlistItemId?: string | null;
}) {
  const params = new URLSearchParams({ plan: plan.symbol });
  if (plan.assetType) params.set('kind', plan.assetType);
  if (plan.watchlistItemId) params.set('from', plan.watchlistItemId);
  return `${ORDERS_PATH}?${params.toString()}`;
}

/** A name that opens its own page, in the color of the text around it. */
export function PortfolioLink({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} className={linkClass}>
      {children}
    </Link>
  );
}
