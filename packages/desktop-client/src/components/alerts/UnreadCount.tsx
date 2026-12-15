import { useTranslation } from 'react-i18next';

import { NavigationCount } from '#components/navigation/NavigationCount';

import { useUnreadAlertCount } from './useAlerts';

/** Unread alerts, beside Alerts and beside More on the phone tab bar. */
export function UnreadCount() {
  const { t } = useTranslation();
  const count = useUnreadAlertCount();
  return (
    <NavigationCount
      count={count}
      label={
        count === 1
          ? t(', 1 unread alert')
          : t(', {{count}} unread alerts', { count })
      }
    />
  );
}
