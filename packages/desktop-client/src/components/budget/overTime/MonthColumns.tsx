import type { ReactNode } from 'react';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { Tooltip } from '@actual-app/components/tooltip';
import { View } from '@actual-app/components/view';

export type MonthColumn = {
  month: string;
  tick: string;
  /** Names the column in full: its month and its figures. */
  title: string;
  isSoFar: boolean;
  budgeted: number;
  /** Stacked upward from zero, in this order in every month. */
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
  /** Makes every column a button. */
  onSelect?: (month: string) => void;
};

// A strip of ground between two segments: their colors alone can be hard to
// tell apart. The thinnest segment still shows.
const GAP = 2;
const MIN_SEGMENT = 1.5;

/**
 * Spending as one bar a month, against that month's budget as a dashed line.
 * A month still under way is drawn hollow, or dim when it is stacked.
 */
export function MonthColumns({
  months,
  height,
  label,
  selected,
  onSelect,
}: MonthColumnsProps) {
  // A net refund has no height; its figure says what it is.
  const heightOf = (value: number) => Math.max(value, 0);
  const most = Math.max(
    1,
    ...months.map(({ budgeted, segments }) =>
      Math.max(
        budgeted,
        segments.reduce((total, { value }) => total + heightOf(value), 0),
      ),
    ),
  );
  // Room for the dashed line at the top.
  const scale = (value: number) => (heightOf(value) / most) * (height - 4);

  return (
    <View
      role="group"
      aria-label={label}
      style={{ flexDirection: 'row', alignItems: 'stretch' }}
    >
      {months.map(
        ({
          month,
          tick,
          title,
          isSoFar,
          budgeted,
          segments,
          caption,
          details,
        }) => {
          const isSelected = month === selected;
          const drawn = segments.filter(({ value }) => value > 0);
          const column = (
            <View style={{ width: '100%', gap: 6 }}>
              {caption}
              <View
                style={{
                  position: 'relative',
                  height,
                  flexDirection: 'column-reverse',
                  alignItems: 'center',
                  borderBottom: `1px solid ${theme.pageTextSubdued}`,
                }}
              >
                {drawn.map(({ key, color, value }) => (
                  <div
                    key={key}
                    style={{
                      boxSizing: 'border-box',
                      flexShrink: 0,
                      width: '60%',
                      maxWidth: 72,
                      marginTop: drawn.length > 1 ? GAP : 0,
                      height: Math.max(
                        scale(value) - (drawn.length > 1 ? GAP : 0),
                        MIN_SEGMENT,
                      ),
                      ...(isSoFar && segments.length === 1
                        ? { border: `2px solid ${color}` }
                        : {
                            backgroundColor: color,
                            opacity: isSoFar ? 0.55 : 1,
                          }),
                    }}
                  />
                ))}
                {budgeted > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: scale(budgeted),
                      borderTop: `1px dashed ${theme.pageText}`,
                    }}
                  />
                )}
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
                {onSelect ? (
                  <Button
                    variant="bare"
                    aria-label={title}
                    aria-pressed={isSelected}
                    onPress={() => onSelect(month)}
                    style={{
                      width: '100%',
                      padding: '4px 0',
                      borderRadius: 4,
                      backgroundColor: isSelected
                        ? theme.tableRowBackgroundHover
                        : undefined,
                    }}
                  >
                    {column}
                  </Button>
                ) : (
                  <div role="img" aria-label={title}>
                    {column}
                  </div>
                )}
              </Tooltip>
            </View>
          );
        },
      )}
    </View>
  );
}
