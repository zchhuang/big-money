import type { ReactNode } from 'react';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Swatch } from '#components/charts/Swatch';
import { PrivacyFilter } from '#components/PrivacyFilter';

export type StatCell = {
  label: string;
  /** The figure, already formatted. */
  value: string;
  /** Chalk when left out. */
  valueColor?: string;
  /** One line of context below the figure. */
  context?: ReactNode;
  /** Its color in the chart the strip sits over. */
  color?: string;
  /** Net worth is the one figure set in Bullion. */
  isNetWorth?: boolean;
};

/**
 * DESIGN.md's Stat Strip: equal cells divided by 1px Lines, the label in
 * Label style, the figure in Mono 22px, one line of context below. On a
 * phone the cells stack, each still divided by a Line. Figures are Chalk;
 * only net worth is set in Bullion.
 */
export function StatStrip({
  cells,
  label,
  isCompact = false,
}: {
  cells: StatCell[];
  /** Many cells: a phone or tablet gives each one a single row. */
  isCompact?: boolean;
  /** What the strip sums up, for assistive technology. */
  label: string;
}) {
  const { isNarrowWidth: isPhone, isWideWidth } = useResponsive();
  const isRows = isCompact && !isWideWidth;
  const isNarrowWidth = isPhone || isRows;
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
            ...(isRows && {
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              padding: '10px 16px',
            }),
            ...(index > 0 &&
              (isNarrowWidth
                ? { borderTop: `1px solid ${theme.tableBorder}` }
                : { borderLeft: `1px solid ${theme.tableBorder}` })),
          }}
        >
          <Text
            style={{
              fontSize: isRows ? 14 : 12,
              color: isRows ? theme.pageText : theme.pageTextSubdued,
              ...(cell.color && {
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }),
              ...(isRows && { flex: 1 }),
            }}
          >
            {cell.color && <Swatch color={cell.color} />}
            {cell.label}
          </Text>
          <Text
            style={{
              ...styles.tnum,
              fontSize: isRows ? 15 : 22,
              fontWeight: 500,
              lineHeight: '28px',
              color: cell.isNetWorth
                ? theme.brand
                : (cell.valueColor ?? theme.pageText),
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              ...(isRows && { order: 2, minWidth: 110, textAlign: 'right' }),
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
