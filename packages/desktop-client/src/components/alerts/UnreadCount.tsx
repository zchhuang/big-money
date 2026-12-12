import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { useUnreadAlertCount } from './useAlerts';

/**
 * The unread count beside a navigation link (Alerts, and More on the phone
 * tab bar): Mono, in the needs-you color, and nothing at all when nothing
 * is unread. Screen readers hear the link's name followed by ", 2 unread
 * alerts"; the bare figure is hidden from them.
 *
 * Not a live region: the count sits inside a link, where a live region
 * would change the link's name and speak each poll's result, once for
 * every copy on screen (the tab bar and the More list show it together).
 * The count is read with the link when the person reaches it.
 */
export function UnreadCount() {
  const { t } = useTranslation();
  const count = useUnreadAlertCount();
  if (count === 0) return null;
  return (
    <span
      style={{
        ...styles.tnum,
        marginLeft: 6,
        fontFamily: 'var(--font-family-figure)',
        fontSize: 12,
        color: theme.warningText,
      }}
    >
      <span aria-hidden="true">{count}</span>
      <span style={styles.visuallyHidden}>
        {count === 1
          ? t(', 1 unread alert')
          : t(', {{count}} unread alerts', { count })}
      </span>
    </span>
  );
}
