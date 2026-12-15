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
