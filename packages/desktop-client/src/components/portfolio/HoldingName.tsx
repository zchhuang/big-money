import { Trans } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

import type { HoldingRow } from './holdingRows';

/** The ticker, then the name; the name alone when there is no ticker. */
export function HoldingName({ row }: { row: HoldingRow }) {
  const { ticker, name, kind, isShort } = row;
  const lead = kind === 'cash' ? <Trans>Cash</Trans> : ticker;
  return (
    <>
      <span style={{ fontWeight: 600 }}>
        {lead ?? name ?? <Trans>Unnamed holding</Trans>}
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
