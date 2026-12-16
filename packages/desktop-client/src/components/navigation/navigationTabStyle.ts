import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

/** A tab of the desktop top bar, and the "…" after the tabs. */
export const navigationTabClassName = css({
  display: 'flex',
  flexShrink: 0,
  alignItems: 'center',
  borderBottom: '2px solid transparent',
  color: theme.pageTextSubdued,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  '&[aria-current="page"], &[data-current]': {
    borderBottomColor: theme.brand,
    color: theme.pageText,
    fontWeight: 600,
  },
  '&:hover': { color: theme.pageText },
});
