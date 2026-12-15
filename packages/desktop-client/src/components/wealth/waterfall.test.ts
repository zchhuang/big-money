import { expect, it } from 'vitest';

import { layOutWaterfall } from './waterfall';

it('steps from the start, filling the height with the levels reached', () => {
  const { start, bars } = layOutWaterfall(1000, [
    { key: 'up', change: 100 },
    { key: 'unknown', change: null },
    { key: 'down', change: -50 },
  ]);
  expect(start).toBe(0);
  expect(bars).toEqual([
    { key: 'up', bottom: 0, top: 1, level: 1 },
    { key: 'unknown', bottom: 1, top: 1, level: 1 },
    { key: 'down', bottom: 0.5, top: 1, level: 0.5 },
  ]);
});

it('keeps one level when nothing moved, and works below zero', () => {
  expect(layOutWaterfall(5, [{ key: 'a', change: 0 }]).start).toBe(0.5);
  const below = layOutWaterfall(-300, [{ key: 'a', change: -100 }]);
  expect([below.start, below.bars[0].level]).toEqual([1, 0]);
});
