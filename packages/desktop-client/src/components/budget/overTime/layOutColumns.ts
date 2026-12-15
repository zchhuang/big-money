type Segment = { key: string; color: string; value: number };
type Column = { budgeted: number; segments: readonly Segment[] };
type Drawn = { key: string; color: string; size: number };

export type ColumnLayout = {
  /** The ends of the scale: the tallest bar or budget, the largest refund. */
  high: number;
  low: number;
  /** Pixels on either side of zero. */
  above: number;
  below: number;
  columns: Array<{
    up: Drawn[];
    down: Drawn[];
    /** From zero, in pixels. */
    budget: number;
    /** What was spent in all, when refunds make it less than the bar. */
    net: number | null;
  }>;
};

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

/**
 * Every month on one scale. Spending stacks up from zero and a net refund
 * hangs below it, so the two together come to the month's figure.
 */
export function layOutColumns(
  months: readonly Column[],
  height: number,
): ColumnLayout {
  const stacks = months.map(({ budgeted, segments }) => {
    const values = segments.map(({ value }) => value);
    return {
      budgeted,
      up: sum(values.filter(value => value > 0)),
      down: sum(values.filter(value => value < 0)),
    };
  });
  const high = Math.max(
    0,
    ...stacks.flatMap(({ up, budgeted }) => [up, budgeted]),
  );
  const low = Math.min(0, ...stacks.map(({ down }) => down));
  // Room for the dashed line at the top.
  const scale = (value: number) =>
    (Math.abs(value) / Math.max(1, high - low)) * (height - 4);
  const below = scale(low);

  return {
    high,
    low,
    above: height - below,
    below,
    columns: months.map(({ segments }, index) => {
      const { up, down, budgeted } = stacks[index];
      const draw = (wanted: (value: number) => boolean) =>
        segments
          .filter(({ value }) => wanted(value))
          .map(({ key, color, value }) => ({ key, color, size: scale(value) }));
      const net = up + down;
      return {
        up: draw(value => value > 0),
        down: draw(value => value < 0),
        budget: budgeted > 0 ? scale(budgeted) : 0,
        net: up > 0 && down < 0 ? Math.sign(net) * scale(net) : null,
      };
    }),
  };
}
