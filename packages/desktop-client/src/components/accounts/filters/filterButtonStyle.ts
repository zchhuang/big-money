import type { CSSProperties } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { radius, spacing } from '@actual-app/components/tokens';

/**
 * A filter's button: outlined in the signal color while it is set. `isTouch`
 * makes it large enough for a finger.
 */
export function filterButtonStyle(
  isSet: boolean,
  isTouch: boolean,
): CSSProperties {
  return {
    minWidth: 0,
    flexShrink: 0,
    height: isTouch ? 40 : 30,
    padding: `0 ${spacing.md}px`,
    fontSize: isTouch ? 14 : 13,
    whiteSpace: 'nowrap',
    borderRadius: radius.sm,
    backgroundColor: 'transparent',
    boxShadow: 'none',
    border: `1px solid ${isSet ? theme.brand : theme.tableBorder}`,
    color: isSet ? theme.pageText : theme.pageTextSubdued,
  };
}
