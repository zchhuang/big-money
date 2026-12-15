import { Trans } from 'react-i18next';

import { Text } from '@actual-app/components/text';

import { PortfolioNote } from './PortfolioNote';

/** This server, or this budget, has no portfolio to show. */
export function PortfolioUnavailable() {
  return (
    <PortfolioNote>
      <Text>
        <Trans>
          Investments come from your server. They show here once you are signed
          in, this budget syncs with it, and the server has bank connections set
          up.
        </Trans>
      </Text>
    </PortfolioNote>
  );
}
