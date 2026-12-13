import type { ReactNode } from 'react';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { PrivacyFilter } from '#components/PrivacyFilter';

export type StatCell = {
  label: string;
  /** The figure, already formatted. */
  value: string;
  /** One line of context below the figure. */
  context?: ReactNode;
};

/**
 * DESIGN.md's Stat Strip: equal cells divided by 1px Lines, the label in
 * Label style, the figure in Mono 22px, one line of context below. On a
 * phone the cells stack, each still divided by a Line. Figures are Chalk:
 * only net worth is set in Bullion, and this strip has no net worth yet.
 */
export function StatStrip({
  cells,
  label,
}: {
  cells: StatCell[];
  /** What the strip sums up, for assistive technology. */
  label: string;
}) {
  const { isNarrowWidth } = useResponsive();
  return (
    <View
      role="group"
      aria-label={label}
      style={{
        flexDirection: isNarrowWidth ? 'column' : 'row',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      {cells.map((cell, index) => (
        <View
          key={cell.label}
          role="group"
          aria-label={cell.label}
          style={{
            flex: 1,
            minWidth: 0,
            gap: 4,
            padding: isNarrowWidth ? '12px 16px' : '14px 18px',
            ...(index > 0 &&
              (isNarrowWidth
                ? { borderTop: `1px solid ${theme.tableBorder}` }
                : { borderLeft: `1px solid ${theme.tableBorder}` })),
          }}
        >
          <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {cell.label}
          </Text>
          <Text
            style={{
              ...styles.tnum,
              fontFamily: 'var(--font-family-figure)',
              fontSize: 22,
              fontWeight: 500,
              lineHeight: '28px',
              color: theme.pageText,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <PrivacyFilter>{cell.value}</PrivacyFilter>
          </Text>
          {cell.context && (
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {cell.context}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}
