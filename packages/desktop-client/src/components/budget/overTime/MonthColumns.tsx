import type { ReactNode } from 'react';
import { Toolbar } from 'react-aria-components';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { Tooltip } from '@actual-app/components/tooltip';
import { View } from '@actual-app/components/view';

import { layOutColumns } from './layOutColumns';

export type MonthColumn = {
  month: string;
  tick: string;
  /** Names the column in full: its month and its figures. */
  title: string;
  isSoFar: boolean;
  budgeted: number;
  /** Stacked from zero, a refund downward, in this order in every month. */
  segments: Array<{ key: string; color: string; value: number }>;
  /** Over the column, in a row of its own so a bar never meets it. */
  caption?: ReactNode;
  details: ReactNode;
};

type MonthColumnsProps = {
  months: MonthColumn[];
  /** Of the bars alone, in pixels. */
  height: number;
  /** Names the chart, for assistive technology. */
  label: string;
  selected: string;
  onSelect: (month: string) => void;
};

// A strip of ground between two segments: their colors alone can be hard to
// tell apart. The thinnest segment still shows.
const GAP = 2;
const MIN_SEGMENT = 1.5;

/**
 * Spending as one bar a month, against that month's budget as a dashed line.
 * A net refund hangs below zero, and a solid line marks what is left.
 * A month still under way is drawn hollow, or dim when it is stacked.
 */
export function MonthColumns({
  months,
  height,
  label,
  selected,
  onSelect,
}: MonthColumnsProps) {
  const { above, below, columns } = layOutColumns(months, height);

  return (
    // One stop for the tab key; the arrow keys go from month to month.
    <Toolbar
      aria-label={label}
      style={{ display: 'flex', alignItems: 'stretch' }}
    >
      {months.map(
        (
          { month, tick, title, isSoFar, segments, caption, details },
          index,
        ) => {
          const isSelected = month === selected;
          const { up, down, budget, net } = columns[index];
          const bar = (
            { key, color, size }: (typeof up)[number],
            count: number,
          ) => (
            <div
              key={key}
              style={{
                boxSizing: 'border-box',
                flexShrink: 0,
                width: '60%',
                maxWidth: 72,
                marginBlock: count > 1 ? `${GAP / 2}px` : 0,
                height: Math.max(size - (count > 1 ? GAP : 0), MIN_SEGMENT),
                ...(isSoFar && segments.length === 1
                  ? { border: `2px solid ${color}` }
                  : { backgroundColor: color, opacity: isSoFar ? 0.55 : 1 }),
              }}
            />
          );
          const column = (
            <View style={{ width: '100%', gap: 6 }}>
              {caption}
              <View style={{ height }}>
                <View
                  style={{
                    position: 'relative',
                    flexShrink: 0,
                    height: above,
                    flexDirection: 'column-reverse',
                    alignItems: 'center',
                    borderBottom: `1px solid ${theme.pageTextSubdued}`,
                  }}
                >
                  {up.map(entry => bar(entry, up.length))}
                  {budget > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: budget,
                        borderTop: `1px dashed ${theme.pageText}`,
                      }}
                    />
                  )}
                  {net !== null && (
                    <div
                      style={{
                        position: 'absolute',
                        left: '12%',
                        right: '12%',
                        bottom: net,
                        borderTop: `2px solid ${theme.pageText}`,
                      }}
                    />
                  )}
                </View>
                <View style={{ height: below, alignItems: 'center' }}>
                  {down.map(entry => bar(entry, down.length))}
                </View>
              </View>
              <span
                style={{
                  textAlign: 'center',
                  whiteSpace: 'nowrap',
                  fontSize: 11,
                  fontWeight: isSelected ? 600 : 400,
                  color: isSelected ? theme.pageText : theme.pageTextSubdued,
                }}
              >
                {tick}
              </span>
            </View>
          );
          return (
            <View key={month} style={{ flex: 1, minWidth: 0 }}>
              <Tooltip content={details} placement="top" offset={4}>
                <Button
                  variant="bare"
                  aria-label={title}
                  aria-pressed={isSelected}
                  onPress={() => onSelect(month)}
                  style={{
                    width: '100%',
                    // A closed group on a phone is half the width: seven months
                    // do not fit at a button's usual least width.
                    minWidth: 0,
                    padding: '4px 0',
                    borderRadius: 4,
                    backgroundColor: isSelected
                      ? theme.tableRowBackgroundHover
                      : undefined,
                  }}
                >
                  {column}
                </Button>
              </Tooltip>
            </View>
          );
        },
      )}
    </Toolbar>
  );
}
