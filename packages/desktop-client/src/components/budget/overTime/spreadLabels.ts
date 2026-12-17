/**
 * Where to put labels that want to be at `tops`, so that none covers another:
 * each moves down past the one above it, then all move up to stay in `height`.
 */
export function spreadLabels(
  tops: readonly number[],
  labelHeight: number,
  height: number,
): number[] {
  const result = [...tops];
  const order = tops.map((_, index) => index).sort((a, b) => tops[a] - tops[b]);
  let lowest = 0;
  for (const index of order) {
    result[index] = Math.max(result[index], lowest);
    lowest = result[index] + labelHeight;
  }
  let highest = height;
  for (const index of order.reverse()) {
    result[index] = Math.min(result[index], highest - labelHeight);
    highest = result[index];
  }
  return result;
}
