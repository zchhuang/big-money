import { useSearchParams } from 'react-router';

import { View } from '@actual-app/components/view';

import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';

import { AutomaticUpdates } from './AutomaticUpdates';
import { BankConnections } from './BankConnections';
import { ManualAccountActions } from './ManualAccountActions';

/**
 * Connections: Plaid is the only way to connect an account. Accounts kept
 * by hand, and bank files imported into them, are the secondary way in.
 */
export function Connections() {
  // Set when an alert opens Connections on one of them.
  const [searchParams] = useSearchParams();
  const focusConnection = searchParams.get('connection');

  return (
    <View style={{ flexShrink: 0, gap: 32, paddingBottom: MOBILE_NAV_HEIGHT }}>
      <BankConnections focusConnection={focusConnection} />
      <AutomaticUpdates />
      <ManualAccountActions />
    </View>
  );
}
