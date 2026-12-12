import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { useUnreadAlertCount } from './useAlerts';

/**
 * The unread count beside the Alerts link: Mono, in the needs-you color,
 * and nothing at all when nothing is unread.
 */
export function UnreadCount() {
  const { t } = useTranslation();
  const count = useUnreadAlertCount();
  if (count === 0) return null;
  return (
    <span
      aria-label={t('{{count}} unread', { count })}
      style={{
        ...styles.tnum,
        marginLeft: 6,
        fontFamily: 'var(--font-family-figure)',
        fontSize: 12,
        color: theme.warningText,
      }}
    >
      {count}
    </span>
  );
}
