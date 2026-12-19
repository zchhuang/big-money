import type { CSSProperties } from 'react';

import { theme } from '@actual-app/components/theme';
import type { SpendingKind } from '@actual-app/core/shared/suggested-budget/models';

/** The order kinds stack in, from the bottom of a month's column. */
export const KIND_ORDER: readonly SpendingKind[] = [
  'usual',
  'yearly',
  'oneOff',
  'moved',
];

/**
 * How each kind is drawn. Never by color alone: solid, dashed outline,
 * hatched and dotted outline, and a key names each.
 */
export function kindStyle(kind: SpendingKind): CSSProperties {
  return KIND_STYLES[kind];
}

const KIND_STYLES: Record<SpendingKind, CSSProperties> = {
  usual: { backgroundColor: theme.chartSeries1 },
  yearly: {
    boxSizing: 'border-box',
    border: `1.5px solid ${theme.chartSeries1}`,
    borderBottomStyle: 'dashed',
  },
  oneOff: {
    boxSizing: 'border-box',
    border: `1px solid ${theme.chartSeries6}`,
    backgroundImage: `repeating-linear-gradient(135deg, ${theme.chartSeries6} 0 2px, transparent 2px 6px)`,
  },
  moved: {
    boxSizing: 'border-box',
    border: `1.5px dotted ${theme.pageTextSubdued}`,
  },
};
