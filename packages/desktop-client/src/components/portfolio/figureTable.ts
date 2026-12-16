import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

/** A small table of figures, its first column and `data-text` ones at the left. */
export const figureTableClass = css({
  width: '100%',
  borderCollapse: 'separate',
  borderSpacing: 0,
  fontSize: 13,
  '& th, & td': {
    borderTop: `1px solid ${theme.tableBorder}`,
    padding: '8px 0 8px 14px',
    textAlign: 'right',
    whiteSpace: 'nowrap',
    fontWeight: 400,
  },
  '& thead th': { borderTop: 0, color: theme.pageTextSubdued, fontSize: 12 },
  '& tr > :first-child': { paddingLeft: 0 },
  '& tr > :first-child, & [data-text]': { textAlign: 'left' },
  '& tfoot th, & tfoot td': { fontWeight: 600 },
});
