import { describe, expect, it } from 'vitest';

import { layOutColumns } from './layOutColumns';

const segment = (key: string, value: number) => ({ key, color: key, value });

describe('layOutColumns', () => {
  it('draws a net refund below zero, and marks what is left of the bar', () => {
    const { high, low, above, below, columns } = layOutColumns(
      [
        {
          budgeted: 800,
          segments: [segment('food', 1000), segment('travel', -500)],
        },
      ],
      154,
    );
    expect([low, high]).toEqual([-500, 1000]);
    // 150 for 1,500: one pixel a ten, and 4 over the tallest.
    expect([above, below]).toEqual([104, 50]);
    const [column] = columns;
    expect(column.up.map(({ key, size }) => [key, size])).toEqual([
      ['food', 100],
    ]);
    expect(column.down.map(({ key, size }) => [key, size])).toEqual([
      ['travel', 50],
    ]);
    // What was spent in all, 500, stands under the budget's 800.
    expect([column.net, column.budget]).toEqual([50, 80]);
  });

  it('gives the whole height to spending when nothing came back', () => {
    const { above, below, columns } = layOutColumns(
      [
        { budgeted: 0, segments: [segment('food', 30), segment('fun', 20)] },
        { budgeted: 100, segments: [segment('food', 0), segment('fun', 0)] },
      ],
      104,
    );
    expect([above, below]).toEqual([104, 0]);
    expect(columns[0].up.map(({ size }) => size)).toEqual([30, 20]);
    expect(columns[0].net).toBeNull();
    expect(columns[1]).toMatchObject({ up: [], down: [], budget: 100 });
  });

  it('can be asked of months with nothing in them', () => {
    const { high, columns } = layOutColumns(
      [{ budgeted: 0, segments: [segment('food', 0)] }],
      44,
    );
    expect(high).toBe(0);
    expect(columns[0].up).toEqual([]);
  });
});
