import { Trans } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

import type { HoldingRow } from './holdingRows';
import { holdingPath, PortfolioLink } from './PortfolioLink';

/**
 * The ticker, then the name; the name alone when there is no ticker. It opens
 * the holding's page.
 */
export function HoldingName({ row }: { row: HoldingRow }) {
  const { ticker, name, kind, isShort, holdingId } = row;
  const isCash = kind === 'cash';
  const lead = isCash ? <Trans>Cash</Trans> : ticker;
  const title = lead ?? name ?? <Trans>Unnamed holding</Trans>;
  return (
    <>
      <span style={{ fontWeight: 600 }}>
        {/* Cash adds up every account's: it is not one holding. */}
        {isCash ? (
          title
        ) : (
          <PortfolioLink to={holdingPath(holdingId)}>{title}</PortfolioLink>
        )}
      </span>
      {lead !== null && name && (
        <span style={{ color: theme.pageTextSubdued }}> {name}</span>
      )}
      {isShort && (
        <span style={{ color: theme.pageTextSubdued }}>
          {' '}
          <Trans>(short)</Trans>
        </span>
      )}
    </>
  );
}
