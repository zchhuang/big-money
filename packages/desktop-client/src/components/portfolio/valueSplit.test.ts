import type { PortfolioHistoryPoint } from '@actual-app/core/types/models';
import { describe, expect, it } from 'vitest';

import { pointsInRange, splitChange, valuePoints } from './valueSplit';

function point(
  date: string,
  value: number | null,
  added: number | null = 0,
  {
    started = 0,
    unknownValues = 0,
  }: { started?: number | null; unknownValues?: number } = {},
): PortfolioHistoryPoint {
  const usd = (minor: number) => ({
    code: 'USD',
    scale: 2,
    minor: String(minor),
  });
  return {
    date,
    value: value === null ? null : usd(value),
    unknownValues,
    added: added === null ? null : usd(added),
    started: started === null ? null : usd(started),
  };
}

describe('splitChange', () => {
  it("is the market's, what was added, and what was connected", () => {
    expect(
      splitChange([
        point('2026-12-01', 1000, null),
        point('2026-12-02', 1650, 500),
        point('2026-12-03', 3600, -100, { started: 2000 }),
      ]),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-03',
      parts: { market: 200n, added: 400n, started: 2000n },
    });
  });

  it('ends on the last day its activity was read for', () => {
    expect(
      splitChange([
        point('2026-12-01', 1000, null),
        point('2026-12-02', 1650, 500),
        point('2026-12-03', 9000, null),
      ]),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-02',
      parts: { market: 150n, added: 500n, started: 0n },
    });
  });

  it.each([
    ['a gap in the activity', [100, null], [0, 0]],
    ['no activity at all', [null, null], [0, 0]],
    ['a holding with a value at one end only', [100, 100], [1, 0]],
  ])('is unknown after %s', (_, [second, third], [before, after]) => {
    const points = [
      point('2026-12-01', 1000, null, { unknownValues: before ?? 0 }),
      point('2026-12-02', 1100, second === null ? null : second),
      point('2026-12-03', 1200, third === null ? null : third, {
        unknownValues: after ?? 0,
      }),
      ...(third === null && second !== null
        ? [point('2026-12-04', 1300, 0)]
        : []),
    ];
    expect(splitChange(points)?.parts).toBeNull();
  });
});

it('is unknown past an account whose first value is unknown', () => {
  // The second account turns out to hold 5,000: nobody gained it.
  const points = [
    point('2026-12-01', 1000, null),
    point('2026-12-02', 1000, 0, { started: null, unknownValues: 1 }),
    point('2026-12-03', 6000, 0),
  ];
  expect(splitChange(points)?.parts).toBeNull();
  expect(valuePoints(points).map(({ putIn }) => putIn)).toEqual([
    1000n,
    null,
    null,
  ]);
});

it('starts a range from the value held when it began', () => {
  const points = [
    point('2026-10-01', 900, null),
    point('2026-11-03', 1000, 50),
    point('2026-12-01', 1100, 60),
    point('2026-12-10', 1200, 70),
  ];
  const month = pointsInRange(points, '1M');
  expect(month.map(({ date, value }) => [date, value?.minor])).toEqual([
    ['2026-11-10', '1000'],
    ['2026-12-01', '1100'],
    ['2026-12-10', '1200'],
  ]);
  // The 50 added before the range is not counted in it.
  expect(splitChange(month)?.parts).toMatchObject({ added: 130n, market: 70n });
  expect(pointsInRange(points, 'All')).toHaveLength(4);
});

it('stops the money put in where it stops being known', () => {
  expect(
    valuePoints([
      point('2026-12-01', 1000, null),
      point('2026-12-02', 1650, 500),
      point('2026-12-03', 1700, null),
      point('2026-12-04', null, 10),
    ]).map(({ value, putIn }) => [value, putIn]),
  ).toEqual([
    [1000n, 1000n],
    [1650n, 1500n],
    [1700n, null],
    [null, null],
  ]);
});
