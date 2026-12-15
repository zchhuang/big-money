import type { CSSProperties } from 'react';
import { Trans } from 'react-i18next';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Link } from '#components/common/Link';

/** Where the server owner reads how to add Plaid keys. */
export const PLAID_SETUP_GUIDE_URL =
  'https://github.com/zchhuang/big-money/blob/main/docs/big-money/PLAID.md';

type ConnectionsUnavailableProps = {
  /** The server's reason, as `bank-connections-get` answered it. */
  reason: string | null;
  style?: CSSProperties;
};

/**
 * Shown in place of the connections list when accounts cannot be connected
 * here. Plaid is the only way in, so this names what is missing and who can
 * fix it, without offering anything else.
 */
export function ConnectionsUnavailable({
  reason,
  style,
}: ConnectionsUnavailableProps) {
  return (
    <View
      role="status"
      style={{
        gap: 8,
        padding: '16px 20px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
        ...style,
      }}
    >
      {reason === 'plaid-not-configured' ? (
        <>
          <Text style={{ fontWeight: 600, color: theme.pageText }}>
            <Trans>Connecting accounts is not set up on this server</Trans>
          </Text>
          <Text style={{ color: theme.pageTextSubdued, lineHeight: 1.5 }}>
            <Trans>
              Big Money connects banks, cards, investments and loans through
              Plaid. The person who runs this server turns it on by adding Plaid
              keys.
            </Trans>
          </Text>
          <Text>
            <Link
              variant="external"
              to={PLAID_SETUP_GUIDE_URL}
              linkColor="muted"
            >
              <Trans>Read the Plaid setup guide</Trans>
            </Link>
          </Text>
        </>
      ) : reason === 'budget-not-synced' ? (
        <>
          <Text style={{ fontWeight: 600, color: theme.pageText }}>
            <Trans>This budget is not on your server yet</Trans>
          </Text>
          <Text style={{ color: theme.pageTextSubdued, lineHeight: 1.5 }}>
            <Trans>
              Connections are kept with the budget on your server. They show
              here once this budget has synced.
            </Trans>
          </Text>
        </>
      ) : (
        <>
          <Text style={{ fontWeight: 600, color: theme.pageText }}>
            <Trans>Your server could not be reached</Trans>
          </Text>
          <Text style={{ color: theme.pageTextSubdued, lineHeight: 1.5 }}>
            <Trans>
              Sign in to your server again to see and connect accounts.
            </Trans>
          </Text>
        </>
      )}
    </View>
  );
}
