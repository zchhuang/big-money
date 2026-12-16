import { NavigationCount } from '#components/navigation/NavigationCount';

import { useUnreadAttention } from './useUnreadAttention';

/** Unread alerts, beside Alerts in the navigation. */
export function UnreadCount() {
  return <NavigationCount {...useUnreadAttention()} />;
}
