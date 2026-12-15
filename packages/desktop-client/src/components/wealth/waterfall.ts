export type WaterfallInput = {
  key: string;
  /** Null is unknown: it has no bar, and the level stays. */
  change: number | null;
};

export type WaterfallBar = {
  key: string;
  /** Shares of the height, from the bottom. */
  bottom: number;
  top: number;
  /** Where the level is after it. */
  level: number;
};

/**
 * Where each change sits between the start and the end. The scale covers the
 * levels reached and nothing more, so changes small beside the total show.
 */
export function layOutWaterfall(
  start: number,
  changes: readonly WaterfallInput[],
): { start: number; bars: WaterfallBar[] } {
  const levels = [start];
  for (const { change } of changes) {
    levels.push((levels.at(-1) ?? start) + (change ?? 0));
  }
  const low = Math.min(...levels);
  const span = Math.max(...levels) - low;
  // With nothing moved, every level is the same: the middle.
  const at = (level: number) => (span === 0 ? 0.5 : (level - low) / span);
  return {
    start: at(start),
    bars: changes.map(({ key }, index) => {
      const before = at(levels[index]);
      const after = at(levels[index + 1]);
      return {
        key,
        bottom: Math.min(before, after),
        top: Math.max(before, after),
        level: after,
      };
    }),
  };
}
