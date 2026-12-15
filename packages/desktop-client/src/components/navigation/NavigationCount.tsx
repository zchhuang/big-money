import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

type NavigationCountProps = {
  count: number;
  /** Read after the link's name, for example ", 2 unread alerts". */
  label: string;
};

/**
 * The count beside a navigation link: Mono, in the needs-you color, and
 * nothing at all at zero. Screen readers hear the link's name followed by
 * `label`; the bare figure is hidden from them.
 *
 * Not a live region: the count sits inside a link, where a live region
 * would change the link's name and speak each update, once for every copy
 * on screen. The count is read with the link when the person reaches it.
 */
export function NavigationCount({ count, label }: NavigationCountProps) {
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
      <span style={styles.visuallyHidden}>{label}</span>
    </span>
  );
}
