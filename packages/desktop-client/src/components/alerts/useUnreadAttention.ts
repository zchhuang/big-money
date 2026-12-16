import { useTranslation } from 'react-i18next';

import { useUnreadAlertCount } from './useAlerts';

/** What the navigation says of Alerts: how many are unread. */
export function useUnreadAttention() {
  const { t } = useTranslation();
  const count = useUnreadAlertCount();
  return {
    count,
    label:
      count === 1
        ? t(', 1 unread alert')
        : t(', {{count}} unread alerts', { count }),
  };
}
